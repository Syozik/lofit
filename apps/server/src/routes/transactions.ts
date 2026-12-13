import { zValidator } from "@hono/zod-validator";
import { negateCents } from "@lofit/domain";
import { newTransactionSchema, transactionImportSchema } from "@lofit/domain/schemas";
import { z } from "zod";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { toTransaction } from "../db/mappers";
import { viewFor } from "../db/view";
import { accounts, transactions, transactionTags } from "../db/schema";
import { invalidBody } from "../http";
import { booked, checkTags, currenciesOf, listTransactions, moves, record } from "../ledger";
import type { Booked } from "../ledger";

export const transactionsRoute = new Hono<AuthEnv>()
    .get("/", async (c) => {
        return c.json(await listTransactions(c.var.userId, c.var.currency));
    })
    .post(
        "/",
        zValidator("json", newTransactionSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const userId = c.var.userId;
            const entry = await booked(c.req.valid("json"), await currenciesOf(userId), c.var.currency);

            const result = await db.transaction(async (tx) => {
                if (entry.id) {
                    const [existing] = await tx
                        .select()
                        .from(transactions)
                        .where(eq(transactions.id, entry.id))
                        .limit(1);
                    if (existing && existing.userId !== userId) {
                        throw new HTTPException(409, { message: "That id is taken" });
                    }
                    if (existing) return { row: existing, created: false };
                }

                const inserted = await record(tx, userId, entry);
                return { row: inserted, created: true };
            });

            const view = await viewFor(userId, c.var.currency);
            return c.json(toTransaction(result.row, entry.tagIds, entry.bookedIn, view), result.created ? 201 : 200);
        },
    )
    .post(
        "/import",
        zValidator("json", transactionImportSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const userId = c.var.userId;
            const { entries, keepBalances } = c.req.valid("json");
            const owned = await currenciesOf(userId);

            const ready: Booked[] = [];
            for (const entry of entries) ready.push(await booked(entry, owned, c.var.currency));

            const added = await db.transaction(async (tx) => {
                const touched = [...new Set(ready.flatMap((entry) => [entry.accountId, ...(entry.toAccountId ? [entry.toAccountId] : [])]))];
                const before = await tx
                    .select({ id: accounts.id, balance: accounts.balance })
                    .from(accounts)
                    .where(and(eq(accounts.userId, userId), inArray(accounts.id, touched)))
                    .for("update");

                const ids = ready.flatMap((entry) => (entry.id ? [entry.id] : []));
                const existing =
                    ids.length > 0
                        ? await tx.select({ id: transactions.id }).from(transactions).where(inArray(transactions.id, ids))
                        : [];
                const taken = new Set(existing.map((row) => row.id));

                let count = 0;
                for (const entry of ready) {
                    if (entry.id && taken.has(entry.id)) continue;
                    await record(tx, userId, entry);
                    count += 1;
                }

                if (keepBalances) {
                    for (const account of before) {
                        await tx
                            .update(accounts)
                            .set({ balance: account.balance })
                            .where(and(eq(accounts.id, account.id), eq(accounts.userId, userId)));
                    }
                }
                return count;
            });

            return c.json({ added }, 201);
        },
    )
    .patch(
        "/:id",
        zValidator("param", z.object({ id: z.uuid() }), (result) => {
            if (!result.success) throw new HTTPException(404, { message: "No such transaction" });
        }),
        zValidator("json", newTransactionSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const id = c.req.param("id");
            const userId = c.var.userId;
            const entry = await booked(c.req.valid("json"), await currenciesOf(userId), c.var.currency);
            const wanted = moves({ ...entry, toAccountId: entry.toAccountId ?? null });

            const row = await db.transaction(async (tx) => {
                const [current] = await tx
                    .select()
                    .from(transactions)
                    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
                    .limit(1)
                    .for("update");

                if (!current) throw new HTTPException(404, { message: "No such transaction" });
                if (current.tripId) throw new HTTPException(409, { message: "Change this in its shared expense" });

                const owned = await tx
                    .select({ id: accounts.id })
                    .from(accounts)
                    .where(and(eq(accounts.userId, userId), inArray(accounts.id, wanted.map((change) => change.accountId))));

                if (owned.length !== wanted.length) {
                    throw new HTTPException(422, { message: "Unknown account" });
                }

                await checkTags(tx, userId, entry);

                const undo = moves(current);

                for (const change of undo) {
                    await tx
                        .update(accounts)
                        .set({ balance: sql`${accounts.balance} + ${negateCents(change.delta)}` })
                        .where(and(eq(accounts.id, change.accountId), eq(accounts.userId, userId)));
                }

                const [updated] = await tx
                    .update(transactions)
                    .set({
                        name: entry.name,
                        kind: entry.kind,
                        accountId: entry.accountId,
                        toAccountId: entry.toAccountId ?? null,
                        amount: entry.amount,
                        toAmount: entry.toAmount,
                        originalAmount: entry.original?.amount ?? null,
                        originalCurrency: entry.original?.currency ?? null,
                        occurredAt: new Date(entry.occurredAt),
                    })
                    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
                    .returning();
                if (!updated) throw new Error("Updating a transaction returned no row.");

                await tx.delete(transactionTags).where(eq(transactionTags.transactionId, id));

                if (entry.tagIds.length > 0) {
                    await tx.insert(transactionTags).values(
                        entry.tagIds.map((tagId, position) => ({
                            transactionId: id,
                            tagId,
                            userId,
                            position,
                        })),
                    );
                }

                for (const change of wanted) {
                    await tx
                        .update(accounts)
                        .set({ balance: sql`${accounts.balance} + ${change.delta}` })
                        .where(and(eq(accounts.id, change.accountId), eq(accounts.userId, userId)));
                }

                return updated;
            });

            return c.json(toTransaction(row, entry.tagIds, entry.bookedIn, await viewFor(userId, c.var.currency)));
        },
    )
    .delete(
        "/:id",
        zValidator("param", z.object({ id: z.uuid() }), (result) => {
            if (!result.success) throw new HTTPException(404, { message: "No such transaction" });
        }),
        async (c) => {
            const id = c.req.param("id");
            const userId = c.var.userId;

            await db.transaction(async (tx) => {
                const [gone] = await tx
                    .delete(transactions)
                    .where(and(eq(transactions.id, id), eq(transactions.userId, userId), isNull(transactions.tripId)))
                    .returning();

                if (!gone) throw new HTTPException(404, { message: "No such transaction" });

                const changes = moves(gone);

                for (const change of changes) {
                    await tx
                        .update(accounts)
                        .set({ balance: sql`${accounts.balance} + ${negateCents(change.delta)}` })
                        .where(and(eq(accounts.id, change.accountId), eq(accounts.userId, userId)));
                }
            });

            return c.body(null, 204);
        },
    );
