import { zValidator } from "@hono/zod-validator";
import type { Currency } from "@lofit/domain";
import { linkTripSchema } from "@lofit/domain/schemas";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { TRIPS_SCOPE } from "../auth/auth";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { accounts, tags, tripExpenses, tripMembers, tripPayments, trips, transactions } from "../db/schema";
import { invalidBody } from "../http";
import { unrecord } from "../ledger";
import { requireScope } from "../mcp/access";
import {
    context,
    createExpense,
    expensePlan,
    openTripAccount,
    paymentEntries,
    recordAll,
    removeExpense,
    replaceExpense,
} from "./trips";

const MANAGER = "lovia";
const CURRENCY: Currency = "EUR";

type Draft = z.output<typeof linkTripSchema>;

const tripParam = zValidator("param", z.object({ id: z.uuid() }), (result) => {
    if (!result.success) throw new HTTPException(404, { message: "No such shared expense" });
});

async function ensureTag(userId: string, name: string): Promise<string> {
    const label = name.slice(0, 40);
    return db.transaction(async (tx) => {
        const [found] = await tx
            .select({ id: tags.id })
            .from(tags)
            .where(and(eq(tags.userId, userId), eq(tags.kind, "expense"), sql`lower(${tags.name}) = lower(${label})`))
            .limit(1);
        if (found) return found.id;

        const [end] = await tx
            .select({ next: sql<number>`coalesce(max(${tags.position}) + 1, 0)::int` })
            .from(tags)
            .where(and(eq(tags.userId, userId), eq(tags.kind, "expense")));
        const [created] = await tx
            .insert(tags)
            .values({ userId, name: label, kind: "expense", position: end?.next ?? 0 })
            .returning({ id: tags.id });
        if (!created) throw new Error("Creating a tag returned no row.");
        return created.id;
    });
}

async function ensureTrip(userId: string, id: string, draft: Draft): Promise<void> {
    const [existing] = await db.select().from(trips).where(eq(trips.id, id)).limit(1);
    if (existing && existing.userId !== userId) {
        throw new HTTPException(409, { message: "That shared expense belongs to someone else" });
    }

    await db.transaction(async (tx) => {
        if (!existing) {
            const account = await openTripAccount(tx, userId, draft.name, CURRENCY);
            await tx
                .insert(trips)
                .values({ id, userId, name: draft.name, currency: CURRENCY, accountId: account.id, managedBy: MANAGER });
        } else if (existing.name !== draft.name) {
            await tx.update(trips).set({ name: draft.name }).where(eq(trips.id, id));
            await tx.update(accounts).set({ name: draft.name }).where(eq(accounts.id, existing.accountId));
        }
        if (existing && (existing.settledAt || existing.managedBy !== MANAGER)) {
            await tx.update(trips).set({ settledAt: null, managedBy: MANAGER }).where(eq(trips.id, id));
        }

        const known = await tx.select().from(tripMembers).where(eq(tripMembers.tripId, id));
        for (const [position, member] of draft.members.entries()) {
            const current = known.find((one) => one.id === member.id);
            if (!current) {
                await tx.insert(tripMembers).values({ id: member.id, tripId: id, userId, name: member.name, self: member.self, position });
            } else if (current.name !== member.name) {
                await tx.update(tripMembers).set({ name: member.name }).where(eq(tripMembers.id, member.id));
            }
        }
    });
}

function sameExpense(row: typeof tripExpenses.$inferSelect, next: Awaited<ReturnType<typeof expensePlan>>["values"]): boolean {
    return (
        row.name === next.name &&
        row.amount === next.amount &&
        row.paidBy === next.paidBy &&
        row.accountId === next.accountId &&
        row.occurredAt.getTime() === next.occurredAt.getTime() &&
        row.shares.join() === next.shares.join() &&
        row.tagIds.join() === next.tagIds.join()
    );
}

export const linkRoute = new Hono<AuthEnv>()
    .use(requireScope(TRIPS_SCOPE))
    .get("/accounts", async (c) => {
        const userId = c.var.userId;
        const shared = db.select({ id: trips.accountId }).from(trips).where(eq(trips.userId, userId));
        const rows = await db
            .select({ id: accounts.id, name: accounts.name, currency: accounts.currency })
            .from(accounts)
            .where(and(eq(accounts.userId, userId), notInArray(accounts.id, shared)))
            .orderBy(accounts.createdAt);
        return c.json(rows);
    })
    .put(
        "/trips/:id",
        tripParam,
        zValidator("json", linkTripSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const userId = c.var.userId;
            const draft = c.req.valid("json");

            await ensureTrip(userId, id, draft);
            const tagIds = [await ensureTag(userId, "trips"), await ensureTag(userId, draft.name)];
            const trip = await context(userId, id);

            const have = await db.select().from(tripExpenses).where(eq(tripExpenses.tripId, id));
            for (const expense of draft.expenses) {
                const plan = await expensePlan(
                    trip,
                    {
                        name: expense.name,
                        amount: expense.amount,
                        paidBy: expense.paidBy,
                        shares: expense.shares,
                        occurredAt: expense.occurredAt,
                        tagIds,
                        ...(expense.paidBy === trip.self.id ? { accountId: draft.accountId } : {}),
                    },
                    c.var.currency,
                );
                const current = have.find((row) => row.id === expense.id);
                if (!current) await createExpense(trip, plan, undefined, expense.id);
                else if (!sameExpense(current, plan.values)) await replaceExpense(trip, expense.id, plan);
            }
            const kept = new Set(draft.expenses.map((expense) => expense.id));
            for (const row of have) if (!kept.has(row.id)) await removeExpense(trip, row.id);

            const paid = await db.select().from(tripPayments).where(eq(tripPayments.tripId, id));
            for (const payment of draft.payments) {
                if (paid.some((row) => row.id === payment.id)) continue;
                const withMe = payment.from === trip.self.id || payment.to === trip.self.id;
                const entries = await paymentEntries(
                    trip,
                    { ...payment, ...(withMe ? { accountId: draft.accountId } : {}) },
                    c.var.currency,
                );
                await db.transaction(async (tx) => {
                    await tx.insert(tripPayments).values({
                        id: payment.id,
                        tripId: id,
                        userId,
                        fromMember: payment.from,
                        toMember: payment.to,
                        amount: payment.amount,
                        accountId: withMe ? draft.accountId : null,
                        occurredAt: new Date(payment.occurredAt),
                    });
                    await recordAll(tx, userId, entries, { tripId: id, tripPaymentId: payment.id });
                });
            }
            const settled = new Set(draft.payments.map((payment) => payment.id));
            for (const row of paid) {
                if (settled.has(row.id)) continue;
                await db.transaction(async (tx) => {
                    await unrecord(tx, userId, eq(transactions.tripPaymentId, row.id));
                    await tx.delete(tripPayments).where(eq(tripPayments.id, row.id));
                });
            }

            return c.json({ expenses: draft.expenses.length, payments: draft.payments.length });
        },
    )
    .post("/trips/:id/release", tripParam, async (c) => {
        const { id } = c.req.valid("param");
        await db
            .update(trips)
            .set({ managedBy: null })
            .where(and(eq(trips.id, id), eq(trips.userId, c.var.userId), eq(trips.managedBy, MANAGER)));
        return c.body(null, 204);
    });
