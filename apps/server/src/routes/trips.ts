import { randomBytes } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { cents, negateCents, shareOf } from "@lofit/domain";
import type { Cents, Currency, SharedTrip, Trip } from "@lofit/domain";
import {
    newTripSchema,
    sharedExpenseSchema,
    sharedPaymentSchema,
    tripConfirmSchema,
    tripExpenseSchema,
    tripMemberSchema,
    tripPatchSchema,
    tripPaymentSchema,
} from "@lofit/domain/schemas";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { accounts, groups, tripExpenses, tripMembers, tripPayments, trips, transactions } from "../db/schema";
import { invalidBody } from "../http";
import { booked, converted, currenciesOf, record, unrecord } from "../ledger";
import type { Booked, Entry, TripLink, Tx } from "../ledger";

type TripRow = typeof trips.$inferSelect;
type MemberRow = typeof tripMembers.$inferSelect;
type ExpenseDraft = z.output<typeof tripExpenseSchema>;
type PaymentDraft = z.output<typeof tripPaymentSchema>;

async function assemble(rows: readonly TripRow[]): Promise<Trip[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);

    const [members, expenses, payments] = await Promise.all([
        db.select().from(tripMembers).where(inArray(tripMembers.tripId, ids)).orderBy(asc(tripMembers.position)),
        db
            .select()
            .from(tripExpenses)
            .where(inArray(tripExpenses.tripId, ids))
            .orderBy(asc(tripExpenses.occurredAt), asc(tripExpenses.createdAt)),
        db
            .select()
            .from(tripPayments)
            .where(inArray(tripPayments.tripId, ids))
            .orderBy(asc(tripPayments.occurredAt), asc(tripPayments.createdAt)),
    ]);

    return rows.map((row) => {
        const trip: Trip = {
            id: row.id,
            name: row.name,
            currency: row.currency as Currency,
            accountId: row.accountId,
            members: members
                .filter((member) => member.tripId === row.id)
                .map((member) => ({ id: member.id, name: member.name, self: member.self })),
            expenses: expenses
                .filter((expense) => expense.tripId === row.id)
                .map((expense) => ({
                    id: expense.id,
                    name: expense.name,
                    amount: expense.amount,
                    paidBy: expense.paidBy,
                    shares: expense.shares,
                    occurredAt: expense.occurredAt.toISOString(),
                    tagIds: expense.tagIds,
                    ...(expense.accountId ? { accountId: expense.accountId } : {}),
                    ...(expense.addedBy ? { addedBy: expense.addedBy } : {}),
                    ...(expense.originalAmount !== null && expense.originalCurrency
                        ? { original: { amount: expense.originalAmount, currency: expense.originalCurrency as Currency } }
                        : {}),
                })),
            payments: payments
                .filter((payment) => payment.tripId === row.id)
                .map((payment) => ({
                    id: payment.id,
                    from: payment.fromMember,
                    to: payment.toMember,
                    amount: payment.amount,
                    occurredAt: payment.occurredAt.toISOString(),
                    ...(payment.accountId ? { accountId: payment.accountId } : {}),
                    ...(payment.confirmed ? {} : { pending: true }),
                    ...(payment.addedBy ? { addedBy: payment.addedBy } : {}),
                })),
        };
        if (row.settledAt) trip.settledAt = row.settledAt.toISOString();
        if (row.shareToken) trip.shareToken = row.shareToken;
        if (row.editToken) trip.editToken = row.editToken;
        if (row.managedBy) trip.managedBy = row.managedBy;
        return trip;
    });
}

export async function tripOf(userId: string, id: string): Promise<Trip> {
    const rows = await db
        .select()
        .from(trips)
        .where(and(eq(trips.id, id), eq(trips.userId, userId)))
        .limit(1);
    const [trip] = await assemble(rows);
    if (!trip) throw new HTTPException(404, { message: "No such shared expense" });
    return trip;
}

export async function context(userId: string, id: string) {
    const [row] = await db
        .select()
        .from(trips)
        .where(and(eq(trips.id, id), eq(trips.userId, userId)))
        .limit(1);
    if (!row) throw new HTTPException(404, { message: "No such shared expense" });

    const [members, owned, tripAccounts] = await Promise.all([
        db.select().from(tripMembers).where(eq(tripMembers.tripId, id)),
        currenciesOf(userId),
        db.select({ id: trips.accountId }).from(trips).where(eq(trips.userId, userId)),
    ]);
    const self = members.find((member) => member.self);
    if (!self) throw new Error("A trip without its owner.");

    return { row, members, self, owned, tripAccounts: new Set(tripAccounts.map((one) => one.id)) };
}

export type Context = Awaited<ReturnType<typeof context>>;

function unmanaged(trip: Context): void {
    if (trip.row.managedBy) {
        throw new HTTPException(409, { message: `This is managed in ${trip.row.managedBy}; change it there` });
    }
}

function open(trip: Context): void {
    unmanaged(trip);
    if (trip.row.settledAt) throw new HTTPException(409, { message: "This is settled; reopen it first" });
}

function payingAccount(trip: Context, accountId: string | undefined): string {
    if (!accountId) throw new HTTPException(422, { message: "Pick the account you paid from" });
    if (!trip.owned.has(accountId) || trip.tripAccounts.has(accountId)) {
        throw new HTTPException(422, { message: "Unknown account" });
    }
    return accountId;
}

function known(members: readonly MemberRow[], ids: readonly string[]): void {
    const all = new Set(members.map((member) => member.id));
    if (ids.some((id) => !all.has(id))) throw new HTTPException(422, { message: "Unknown person" });
}

async function expenseEntries(
    trip: Context,
    draft: ExpenseDraft,
    amount: Cents,
    accountId: string | undefined,
    display: string,
): Promise<Booked[]> {
    const mine = shareOf({ amount, shares: draft.shares, paidBy: draft.paidBy }, trip.self.id);
    const rest = cents(amount - mine);
    const base = { name: draft.name, occurredAt: draft.occurredAt, currency: trip.row.currency as Currency };
    const entries: Entry[] = [];

    if (mine > 0) {
        entries.push({
            ...base,
            kind: "expense",
            tagIds: draft.tagIds,
            accountId: accountId ?? trip.row.accountId,
            amount: negateCents(mine),
        });
    }
    if (accountId && rest > 0) {
        entries.push({
            ...base,
            kind: "transfer",
            tagIds: [],
            accountId,
            toAccountId: trip.row.accountId,
            amount: negateCents(rest),
            toAmount: rest,
        });
    }

    return Promise.all(entries.map((entry) => booked(entry, trip.owned, display)));
}

export async function expensePlan(trip: Context, draft: ExpenseDraft, display: string) {
    known(trip.members, [draft.paidBy, ...draft.shares]);
    const accountId = draft.paidBy === trip.self.id ? payingAccount(trip, draft.accountId) : undefined;
    const paid = draft.currency ?? trip.row.currency;
    const foreign = paid !== trip.row.currency;
    const amount = foreign
        ? await converted(draft.amount, paid, trip.row.currency, draft.occurredAt.slice(0, 10))
        : draft.amount;
    if (amount <= 0) throw new HTTPException(422, { message: "That amount is too small to split" });

    return {
        entries: await expenseEntries(trip, draft, amount, accountId, display),
        values: {
            name: draft.name,
            amount,
            originalAmount: foreign ? draft.amount : null,
            originalCurrency: foreign ? paid : null,
            paidBy: draft.paidBy,
            accountId: accountId ?? null,
            shares: draft.shares,
            tagIds: draft.tagIds,
            occurredAt: new Date(draft.occurredAt),
        },
    };
}

export async function paymentEntries(trip: Context, draft: PaymentDraft, display: string): Promise<Booked[]> {
    known(trip.members, [draft.from, draft.to]);
    const paying = draft.from === trip.self.id;
    if (!paying && draft.to !== trip.self.id) return [];

    const other = trip.members.find((member) => member.id === (paying ? draft.to : draft.from));
    const name = `${trip.row.name}: ${paying ? `paid ${other?.name}` : `${other?.name} paid`}`;

    if (draft.outside) {
        const settled: Entry = {
            name: `${name} outside lofit`,
            kind: "transfer",
            tagIds: [],
            accountId: trip.row.accountId,
            amount: paying ? draft.amount : negateCents(draft.amount),
            occurredAt: draft.occurredAt,
            currency: trip.row.currency as Currency,
        };
        return [await booked(settled, trip.owned, display)];
    }

    const accountId = payingAccount(trip, draft.accountId);
    const entry: Entry = {
        name,
        kind: "transfer",
        tagIds: [],
        accountId: paying ? accountId : trip.row.accountId,
        toAccountId: paying ? trip.row.accountId : accountId,
        amount: negateCents(draft.amount),
        ...(paying ? { toAmount: draft.amount } : {}),
        occurredAt: draft.occurredAt,
        currency: trip.row.currency as Currency,
    };

    return [await booked(entry, trip.owned, display)];
}

const MAX_EXPENSES = 1000;
const MAX_PAYMENTS = 1000;
const MAX_PEOPLE = 30;

export type ExpensePlan = Awaited<ReturnType<typeof expensePlan>>;

export async function createExpense(trip: Context, plan: ExpensePlan, addedBy?: string, itemId?: string): Promise<void> {
    const { id, userId } = trip.row;
    await db.transaction(async (tx) => {
        const [expense] = await tx
            .insert(tripExpenses)
            .values({ ...plan.values, ...(itemId ? { id: itemId } : {}), tripId: id, userId, addedBy: addedBy ?? null })
            .returning({ id: tripExpenses.id });
        await recordAll(tx, userId, plan.entries, { tripId: id, tripExpenseId: expense!.id });
    });
}

export async function replaceExpense(trip: Context, itemId: string, plan: ExpensePlan): Promise<void> {
    const { id, userId } = trip.row;
    await db.transaction(async (tx) => {
        const [expense] = await tx
            .update(tripExpenses)
            .set(plan.values)
            .where(and(eq(tripExpenses.id, itemId), eq(tripExpenses.tripId, id)))
            .returning({ id: tripExpenses.id });
        if (!expense) throw new HTTPException(404, { message: "No such expense" });

        await unrecord(tx, userId, eq(transactions.tripExpenseId, itemId));
        await recordAll(tx, userId, plan.entries, { tripId: id, tripExpenseId: itemId });
    });
}

export async function removeExpense(trip: Context, itemId: string): Promise<void> {
    const { id, userId } = trip.row;
    await db.transaction(async (tx) => {
        await unrecord(tx, userId, eq(transactions.tripExpenseId, itemId));
        const gone = await tx
            .delete(tripExpenses)
            .where(and(eq(tripExpenses.id, itemId), eq(tripExpenses.tripId, id)))
            .returning({ id: tripExpenses.id });
        if (gone.length === 0) throw new HTTPException(404, { message: "No such expense" });
    });
}

export async function recordAll(tx: Tx, userId: string, entries: readonly Booked[], link: TripLink): Promise<void> {
    for (const entry of entries) await record(tx, userId, entry, link);
}

export async function openTripAccount(tx: Tx, userId: string, name: string, currency: string): Promise<{ id: string }> {
    const [group] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.userId, userId))
        .orderBy(asc(groups.invests), asc(groups.position))
        .limit(1);
    if (!group) throw new HTTPException(422, { message: "Add an account group first" });

    const [account] = await tx
        .insert(accounts)
        .values({ userId, name, subtitle: "Shared expense", groupId: group.id, balance: cents(0), currency, provenance: "manual" })
        .returning({ id: accounts.id });
    if (!account) throw new Error("Opening the shared-expense account returned no row.");
    return account;
}

function newToken(): string {
    return randomBytes(18).toString("base64url");
}

const tripParam = zValidator("param", z.object({ id: z.uuid() }), (result) => {
    if (!result.success) throw new HTTPException(404, { message: "No such shared expense" });
});

const itemParam = zValidator("param", z.object({ id: z.uuid(), itemId: z.uuid() }), (result) => {
    if (!result.success) throw new HTTPException(404, { message: "Not found" });
});

function body<T extends z.ZodType>(schema: T) {
    return zValidator("json", schema, (result, c) => {
        if (!result.success) return invalidBody(c, result.error.issues);
    });
}

export const tripsRoute = new Hono<AuthEnv>()
    .get("/", async (c) => {
        const rows = await db
            .select()
            .from(trips)
            .where(eq(trips.userId, c.var.userId))
            .orderBy(asc(trips.createdAt));
        return c.json(await assemble(rows));
    })
    .post("/", body(newTripSchema), async (c) => {
        const draft = c.req.valid("json");
        const userId = c.var.userId;

        const id = await db.transaction(async (tx) => {
            const currency = draft.currency ?? c.var.currency;
            const account = await openTripAccount(tx, userId, draft.name, currency);

            const [created] = await tx
                .insert(trips)
                .values({ userId, name: draft.name, currency, accountId: account.id })
                .returning({ id: trips.id });

            await tx.insert(tripMembers).values(
                [draft.selfName, ...draft.members].map((name, position) => ({
                    tripId: created!.id,
                    userId,
                    name,
                    self: position === 0,
                    position,
                })),
            );

            return created!.id;
        });

        return c.json(await tripOf(userId, id), 201);
    })
    .patch("/:id", tripParam, body(tripPatchSchema), async (c) => {
        const id = c.req.param("id");
        const userId = c.var.userId;
        const patch = c.req.valid("json");
        const trip = await context(userId, id);
        if (patch.name || patch.settled !== undefined || patch.editable) unmanaged(trip);

        await db.transaction(async (tx) => {
            await tx
                .update(trips)
                .set({
                    ...(patch.name ? { name: patch.name } : {}),
                    ...(patch.settled === undefined ? {} : { settledAt: patch.settled ? new Date() : null }),
                    ...(patch.shared === undefined
                        ? {}
                        : { shareToken: patch.shared ? (trip.row.shareToken ?? newToken()) : null }),
                    ...(patch.editable === undefined
                        ? {}
                        : { editToken: patch.editable ? (trip.row.editToken ?? newToken()) : null }),
                })
                .where(eq(trips.id, id));
            if (patch.name) {
                await tx.update(accounts).set({ name: patch.name }).where(eq(accounts.id, trip.row.accountId));
            }
        });

        return c.json(await tripOf(userId, id));
    })
    .delete("/:id", tripParam, async (c) => {
        const id = c.req.param("id");
        const userId = c.var.userId;
        const trip = await context(userId, id);

        await db.transaction(async (tx) => {
            await unrecord(
                tx,
                userId,
                or(
                    eq(transactions.tripId, id),
                    eq(transactions.accountId, trip.row.accountId),
                    eq(transactions.toAccountId, trip.row.accountId),
                ),
            );
            await tx.delete(trips).where(eq(trips.id, id));
            await tx.delete(accounts).where(eq(accounts.id, trip.row.accountId));
        });

        return c.body(null, 204);
    })
    .post("/:id/members", tripParam, body(tripMemberSchema), async (c) => {
        const id = c.req.param("id");
        const userId = c.var.userId;
        const trip = await context(userId, id);
        open(trip);

        await db.insert(tripMembers).values({
            tripId: id,
            userId,
            name: c.req.valid("json").name,
            position: trip.members.reduce((next, member) => Math.max(next, member.position + 1), 0),
        });

        return c.json(await tripOf(userId, id), 201);
    })
    .post("/:id/expenses", tripParam, body(tripExpenseSchema), async (c) => {
        const id = c.req.param("id");
        const userId = c.var.userId;
        const trip = await context(userId, id);
        open(trip);
        await createExpense(trip, await expensePlan(trip, c.req.valid("json"), c.var.currency));

        return c.json(await tripOf(userId, id), 201);
    })
    .patch("/:id/expenses/:itemId", itemParam, body(tripExpenseSchema), async (c) => {
        const { id, itemId } = c.req.valid("param");
        const userId = c.var.userId;
        const trip = await context(userId, id);
        open(trip);
        await replaceExpense(trip, itemId, await expensePlan(trip, c.req.valid("json"), c.var.currency));

        return c.json(await tripOf(userId, id));
    })
    .delete("/:id/expenses/:itemId", itemParam, async (c) => {
        const { id, itemId } = c.req.valid("param");
        const userId = c.var.userId;
        const trip = await context(userId, id);
        open(trip);
        await removeExpense(trip, itemId);

        return c.json(await tripOf(userId, id));
    })
    .post("/:id/payments", tripParam, body(tripPaymentSchema), async (c) => {
        const id = c.req.param("id");
        const userId = c.var.userId;
        const draft = c.req.valid("json");
        const trip = await context(userId, id);
        open(trip);
        const entries = await paymentEntries(trip, draft, c.var.currency);

        await db.transaction(async (tx) => {
            const [payment] = await tx
                .insert(tripPayments)
                .values({
                    tripId: id,
                    userId,
                    fromMember: draft.from,
                    toMember: draft.to,
                    amount: draft.amount,
                    accountId: entries.length > 0 ? (draft.accountId ?? null) : null,
                    occurredAt: new Date(draft.occurredAt),
                })
                .returning({ id: tripPayments.id });
            await recordAll(tx, userId, entries, { tripId: id, tripPaymentId: payment!.id });
        });

        return c.json(await tripOf(userId, id), 201);
    })
    .post("/:id/payments/:itemId/confirm", itemParam, body(tripConfirmSchema), async (c) => {
        const { id, itemId } = c.req.valid("param");
        const userId = c.var.userId;
        const { accountId, outside } = c.req.valid("json");
        const trip = await context(userId, id);
        open(trip);

        const [payment] = await db
            .select()
            .from(tripPayments)
            .where(and(eq(tripPayments.id, itemId), eq(tripPayments.tripId, id)))
            .limit(1);
        if (!payment) throw new HTTPException(404, { message: "No such payment" });
        if (payment.confirmed) throw new HTTPException(409, { message: "That payment is already confirmed" });

        const entries = await paymentEntries(
            trip,
            {
                from: payment.fromMember,
                to: payment.toMember,
                amount: payment.amount,
                accountId,
                outside,
                occurredAt: payment.occurredAt.toISOString(),
            },
            c.var.currency,
        );

        await db.transaction(async (tx) => {
            const confirmed = await tx
                .update(tripPayments)
                .set({ confirmed: true, accountId: accountId ?? null })
                .where(and(eq(tripPayments.id, itemId), eq(tripPayments.confirmed, false)))
                .returning({ id: tripPayments.id });
            if (confirmed.length === 0) throw new HTTPException(409, { message: "That payment is already confirmed" });
            await recordAll(tx, userId, entries, { tripId: id, tripPaymentId: itemId });
        });

        return c.json(await tripOf(userId, id));
    })
    .delete("/:id/payments/:itemId", itemParam, async (c) => {
        const { id, itemId } = c.req.valid("param");
        const userId = c.var.userId;
        open(await context(userId, id));

        await db.transaction(async (tx) => {
            await unrecord(tx, userId, eq(transactions.tripPaymentId, itemId));
            const gone = await tx
                .delete(tripPayments)
                .where(and(eq(tripPayments.id, itemId), eq(tripPayments.tripId, id)))
                .returning({ id: tripPayments.id });
            if (gone.length === 0) throw new HTTPException(404, { message: "No such payment" });
        });

        return c.json(await tripOf(userId, id));
    });

async function sharedContext(token: string) {
    const [row] =
        token.length >= 16
            ? await db
                  .select({ id: trips.id, userId: trips.userId, editToken: trips.editToken })
                  .from(trips)
                  .where(or(eq(trips.shareToken, token), eq(trips.editToken, token)))
                  .limit(1)
            : [];
    if (!row) throw new HTTPException(404, { message: "This link is no longer shared" });
    return { trip: await context(row.userId, row.id), canEdit: row.editToken === token };
}

async function editing(token: string): Promise<Context> {
    const { trip, canEdit } = await sharedContext(token);
    if (!canEdit) throw new HTTPException(403, { message: "This link is read-only" });
    open(trip);
    return trip;
}

async function sharedView(token: string): Promise<SharedTrip> {
    const { trip: found, canEdit } = await sharedContext(token);
    const trip = await tripOf(found.row.userId, found.row.id);
    return {
        name: trip.name,
        currency: trip.currency,
        members: trip.members,
        expenses: trip.expenses.map(({ accountId: _account, tagIds: _tags, ...expense }) => expense),
        payments: trip.payments.map(({ accountId: _account, ...payment }) => payment),
        ...(trip.settledAt ? { settledAt: trip.settledAt } : {}),
        canEdit: canEdit && !found.row.managedBy,
    };
}

async function friendExpense(trip: Context, itemId: string) {
    const [expense] = await db
        .select()
        .from(tripExpenses)
        .where(and(eq(tripExpenses.id, itemId), eq(tripExpenses.tripId, trip.row.id)))
        .limit(1);
    if (!expense) throw new HTTPException(404, { message: "No such expense" });
    if (expense.paidBy === trip.self.id) {
        throw new HTTPException(403, { message: `Only ${trip.self.name} can change what they paid` });
    }
    return expense;
}

function friendDraft(trip: Context, draft: z.output<typeof sharedExpenseSchema>, tagIds: string[]): ExpenseDraft {
    known(trip.members, [draft.by]);
    if (draft.paidBy === trip.self.id) {
        throw new HTTPException(403, { message: `Only ${trip.self.name} can add what they paid` });
    }
    const { by: _by, ...expense } = draft;
    return { ...expense, tagIds };
}

const sharedItemParam = zValidator("param", z.object({ token: z.string(), itemId: z.uuid() }), (result) => {
    if (!result.success) throw new HTTPException(404, { message: "Not found" });
});

export const sharedTripsRoute = new Hono()
    .use(async (c, next) => {
        await next();
        c.header("Cache-Control", "no-store");
        c.header("X-Robots-Tag", "noindex");
    })
    .get("/:token", async (c) => c.json(await sharedView(c.req.param("token"))))
    .post("/:token/members", body(tripMemberSchema), async (c) => {
        const token = c.req.param("token");
        const trip = await editing(token);
        const { name } = c.req.valid("json");

        if (trip.members.length >= MAX_PEOPLE) throw new HTTPException(409, { message: "That is too many people" });
        if (trip.members.some((member) => member.name.toLowerCase() === name.toLowerCase())) {
            throw new HTTPException(409, { message: "That name is already here; pick it from the list" });
        }

        const [member] = await db
            .insert(tripMembers)
            .values({
                tripId: trip.row.id,
                userId: trip.row.userId,
                name,
                position: trip.members.reduce((next, one) => Math.max(next, one.position + 1), 0),
            })
            .returning({ id: tripMembers.id });

        return c.json({ memberId: member!.id, trip: await sharedView(token) }, 201);
    })
    .post("/:token/expenses", body(sharedExpenseSchema), async (c) => {
        const token = c.req.param("token");
        const trip = await editing(token);
        const draft = c.req.valid("json");

        const [existing] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(tripExpenses)
            .where(eq(tripExpenses.tripId, trip.row.id));
        if ((existing?.count ?? 0) >= MAX_EXPENSES) throw new HTTPException(409, { message: "That is too many expenses" });

        await createExpense(trip, await expensePlan(trip, friendDraft(trip, draft, []), trip.row.currency), draft.by);
        return c.json(await sharedView(token), 201);
    })
    .patch("/:token/expenses/:itemId", sharedItemParam, body(sharedExpenseSchema), async (c) => {
        const { token, itemId } = c.req.valid("param");
        const trip = await editing(token);
        const current = await friendExpense(trip, itemId);
        const draft = friendDraft(trip, c.req.valid("json"), current.tagIds);

        await replaceExpense(trip, itemId, await expensePlan(trip, draft, trip.row.currency));
        return c.json(await sharedView(token));
    })
    .delete("/:token/expenses/:itemId", sharedItemParam, async (c) => {
        const { token, itemId } = c.req.valid("param");
        const trip = await editing(token);
        await friendExpense(trip, itemId);

        await removeExpense(trip, itemId);
        return c.json(await sharedView(token));
    })
    .post("/:token/payments", body(sharedPaymentSchema), async (c) => {
        const token = c.req.param("token");
        const trip = await editing(token);
        const draft = c.req.valid("json");
        known(trip.members, [draft.from, draft.to, draft.by]);

        const [existing] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(tripPayments)
            .where(eq(tripPayments.tripId, trip.row.id));
        if ((existing?.count ?? 0) >= MAX_PAYMENTS) throw new HTTPException(409, { message: "That is too many payments" });

        await db.insert(tripPayments).values({
            tripId: trip.row.id,
            userId: trip.row.userId,
            fromMember: draft.from,
            toMember: draft.to,
            amount: draft.amount,
            confirmed: draft.from !== trip.self.id && draft.to !== trip.self.id,
            addedBy: draft.by,
            occurredAt: new Date(draft.occurredAt),
        });

        return c.json(await sharedView(token), 201);
    })
    .delete("/:token/payments/:itemId", sharedItemParam, async (c) => {
        const { token, itemId } = c.req.valid("param");
        const trip = await editing(token);

        const [payment] = await db
            .select()
            .from(tripPayments)
            .where(and(eq(tripPayments.id, itemId), eq(tripPayments.tripId, trip.row.id)))
            .limit(1);
        if (!payment) throw new HTTPException(404, { message: "No such payment" });
        const withOwner = payment.fromMember === trip.self.id || payment.toMember === trip.self.id;
        if (!payment.addedBy || payment.accountId || (withOwner && payment.confirmed)) {
            throw new HTTPException(403, { message: `Only ${trip.self.name} can undo this payment` });
        }

        const gone = await db
            .delete(tripPayments)
            .where(
                and(
                    eq(tripPayments.id, itemId),
                    isNull(tripPayments.accountId),
                    withOwner ? eq(tripPayments.confirmed, false) : undefined,
                ),
            )
            .returning({ id: tripPayments.id });
        if (gone.length === 0) throw new HTTPException(409, { message: "That payment was just confirmed" });
        return c.json(await sharedView(token));
    });
