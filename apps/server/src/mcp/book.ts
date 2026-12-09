import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "../db/client";
import {
    toAccount,
    toBudget,
    toGroup,
    toHolding,
    toRecurring,
    toRecurringBuy,
    toSnapshots,
    toTag,
    toTrade,
} from "../db/mappers";
import {
    accounts,
    budgets,
    groups,
    holdingTrades,
    holdings,
    recurring,
    recurringBuys,
    snapshots,
    tags,
} from "../db/schema";
import { viewFor } from "../db/view";

export type Reader = { userId: string; currency: string };

export async function loadAccounts({ userId, currency }: Reader) {
    const [accountRows, groupRows, view] = await Promise.all([
        db.select().from(accounts).where(eq(accounts.userId, userId)).orderBy(asc(accounts.createdAt)),
        db.select().from(groups).where(eq(groups.userId, userId)).orderBy(asc(groups.position)),
        viewFor(userId, currency),
    ]);

    return { accounts: accountRows.map((row) => toAccount(row, view)), groups: groupRows.map(toGroup) };
}

export async function loadTags({ userId }: Reader) {
    const rows = await db.select().from(tags).where(eq(tags.userId, userId)).orderBy(asc(tags.position));
    return rows.map(toTag);
}

export async function loadBudgets({ userId, currency }: Reader) {
    const rows = await db.select().from(budgets).where(eq(budgets.userId, userId));
    const view = await viewFor(userId, currency);
    return rows.map((row) => toBudget(row, view));
}

export async function loadHoldings({ userId, currency }: Reader) {
    const rows = await db.select().from(holdings).where(eq(holdings.userId, userId));
    const view = await viewFor(userId, currency);
    return rows.map((row) => toHolding(row, view));
}

export async function loadTrades({ userId, currency }: Reader, limit: number) {
    const rows = await db
        .select()
        .from(holdingTrades)
        .where(eq(holdingTrades.userId, userId))
        .orderBy(desc(holdingTrades.day), desc(holdingTrades.createdAt))
        .limit(limit);
    const view = await viewFor(userId, currency);
    return rows.map((row) => toTrade(row, view));
}

export async function loadSnapshots({ userId, currency }: Reader, from?: string, to?: string) {
    const rows = await db
        .select()
        .from(snapshots)
        .where(
            and(
                eq(snapshots.userId, userId),
                from ? gte(snapshots.day, from) : undefined,
                to ? lte(snapshots.day, to) : undefined,
            ),
        )
        .orderBy(asc(snapshots.day));
    const view = await viewFor(userId, currency, rows[0]?.day);
    return toSnapshots(rows, view);
}

export async function loadRecurring({ userId, currency }: Reader) {
    const [rows, buyRows, view] = await Promise.all([
        db.select().from(recurring).where(eq(recurring.userId, userId)).orderBy(asc(recurring.nextDue)),
        db.select().from(recurringBuys).where(eq(recurringBuys.userId, userId)).orderBy(asc(recurringBuys.nextDue)),
        viewFor(userId, currency),
    ]);

    return { recurring: rows.map((row) => toRecurring(row, view)), buys: buyRows.map(toRecurringBuy) };
}
