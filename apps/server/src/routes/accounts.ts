import { zValidator } from "@hono/zod-validator";
import { balanceChanges, negateCents, restated } from "@lofit/domain";
import { accountBalanceSchema, newAccountSchema } from "@lofit/domain/schemas";
import { and, asc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { toAccount } from "../db/mappers";
import { viewFor } from "../db/view";
import { accounts, groups, holdings, transactions, tripExpenses, tripPayments, trips } from "../db/schema";
import { invalidBody } from "../http";
import type { Tx } from "../ledger";

async function outsideTrips(tx: Tx, id: string, userId: string): Promise<void> {
    const [trip] = await tx
        .select({ id: trips.id })
        .from(trips)
        .where(and(eq(trips.accountId, id), eq(trips.userId, userId)))
        .limit(1);
    if (trip) throw new HTTPException(409, { message: "This balance belongs to a shared expense; change it there" });
}

async function unusedByTrips(tx: Tx, id: string): Promise<void> {
    const [expense] = await tx.select({ id: tripExpenses.id }).from(tripExpenses).where(eq(tripExpenses.accountId, id)).limit(1);
    const [payment] = await tx.select({ id: tripPayments.id }).from(tripPayments).where(eq(tripPayments.accountId, id)).limit(1);
    if (expense || payment) {
        throw new HTTPException(409, { message: "This account paid for shared expenses; delete those first" });
    }
}

export const accountsRoute = new Hono<AuthEnv>()
    .get("/", async (c) => {
        const rows = await db
            .select({ account: accounts, tripId: trips.id })
            .from(accounts)
            .innerJoin(groups, eq(groups.id, accounts.groupId))
            .leftJoin(trips, eq(trips.accountId, accounts.id))
            .where(eq(accounts.userId, c.var.userId))
            .orderBy(asc(groups.position), asc(accounts.createdAt), asc(accounts.name));

        const view = await viewFor(c.var.userId, c.var.currency);
        return c.json(
            rows.map((row) => ({ ...toAccount(row.account, view), ...(row.tripId ? { tripId: row.tripId } : {}) })),
        );
    })
    .post(
        "/",
        zValidator("json", newAccountSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const draft = c.req.valid("json");
            const userId = c.var.userId;

            const result = await db.transaction(async (tx) => {
                if (draft.id) {
                    const [same] = await tx
                        .select()
                        .from(accounts)
                        .where(and(eq(accounts.id, draft.id), eq(accounts.userId, userId)))
                        .limit(1);
                    if (same) return { row: same, created: false };
                }

                const [group] = await tx
                    .select({ id: groups.id })
                    .from(groups)
                    .where(and(eq(groups.id, draft.groupId), eq(groups.userId, userId)))
                    .limit(1);

                if (!group) throw new HTTPException(422, { message: "Unknown group" });

                const [created] = await tx
                    .insert(accounts)
                    .values({
                        ...(draft.id ? { id: draft.id } : {}),
                        userId,
                        name: draft.name,
                        subtitle: draft.subtitle,
                        groupId: draft.groupId,
                        balance: draft.balance,
                        currency: draft.currency ?? c.var.currency,
                        provenance: "manual",
                        statedAt: new Date(),
                    })
                    .returning();

                return { row: created!, created: true };
            });

            const view = await viewFor(userId, c.var.currency);
            return c.json(toAccount(result.row, view), result.created ? 201 : 200);
        },
    )
    .patch(
        "/:id",
        zValidator("param", z.object({ id: z.uuid() }), (result) => {
            if (!result.success) throw new HTTPException(404, { message: "No such account" });
        }),
        zValidator("json", accountBalanceSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const id = c.req.param("id");
            const { balance } = c.req.valid("json");
            const userId = c.var.userId;

            const row = await db.transaction(async (tx) => {
                const [current] = await tx
                    .select()
                    .from(accounts)
                    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
                    .limit(1);

                if (!current) throw new HTTPException(404, { message: "No such account" });
                await outsideTrips(tx, id, userId);

                const now = new Date();
                const since = current.statedAt ?? current.lastSyncedAt ?? current.createdAt;
                const next = restated(
                    toAccount(current),
                    balance,
                    now.toISOString(),
                    since.toISOString(),
                );

                const [updated] = await tx
                    .update(accounts)
                    .set({ balance: next.balance, statedAt: now, change: next.change })
                    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
                    .returning();

                return updated!;
            });

            return c.json(toAccount(row, await viewFor(userId, c.var.currency)));
        },
    )
    .delete(
        "/:id",
        zValidator("param", z.object({ id: z.uuid() }), (result) => {
            if (!result.success) throw new HTTPException(404, { message: "No such account" });
        }),
        async (c) => {
            const id = c.req.param("id");
            const userId = c.var.userId;

            const removed = await db.transaction(async (tx) => {
                const [account] = await tx
                    .select({ id: accounts.id })
                    .from(accounts)
                    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
                    .limit(1);

                if (!account) throw new HTTPException(404, { message: "No such account" });
                await outsideTrips(tx, id, userId);
                await unusedByTrips(tx, id);

                const gone = await tx
                    .delete(transactions)
                    .where(
                        and(
                            eq(transactions.userId, userId),
                            or(eq(transactions.accountId, id), eq(transactions.toAccountId, id)),
                        ),
                    )
                    .returning();

                for (const entry of gone) {
                    const changes = balanceChanges({
                        accountId: entry.accountId,
                        toAccountId: entry.toAccountId ?? undefined,
                        amount: entry.amount,
                        toAmount: entry.toAmount ?? undefined,
                    });
                    for (const change of changes.filter((other) => other.accountId !== id)) {
                        await tx
                            .update(accounts)
                            .set({ balance: sql`${accounts.balance} + ${negateCents(change.delta)}` })
                            .where(and(eq(accounts.id, change.accountId), eq(accounts.userId, userId)));
                    }
                }

                const sold = await tx
                    .delete(holdings)
                    .where(and(eq(holdings.accountId, id), eq(holdings.userId, userId)))
                    .returning({ id: holdings.id });

                await tx.delete(accounts).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));

                return { transactions: gone.length, holdings: sold.length };
            });

            return c.json(removed);
        },
    );
