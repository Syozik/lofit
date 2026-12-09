import {
    holdingGain,
    holdingValue,
    isDay,
    netWorthGroups,
    netWorthItems,
    primaryTagId,
    sumItems,
    TRANSACTION_KINDS,
} from "@lofit/domain";
import type { Cadence, Transaction } from "@lofit/domain";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listTransactions } from "../ledger";
import {
    loadAccounts,
    loadBudgets,
    loadHoldings,
    loadRecurring,
    loadSnapshots,
    loadTags,
    loadTrades,
} from "./book";
import type { Reader } from "./book";

const day = z.string().refine(isDay, "Use a YYYY-MM-DD date");

const readOnly = { readOnlyHint: true, openWorldHint: false };

function money(amount: number): number {
    return amount / 100;
}

function today(): string {
    return new Date().toISOString().slice(0, 10);
}

function reply(data: unknown) {
    return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function named<T extends { id: string; name: string }>(items: readonly T[], name: string, what: string): T {
    const wanted = name.trim().toLowerCase();
    const found = items.find((item) => item.name.toLowerCase() === wanted);
    if (!found) {
        throw new Error(`No ${what} called "${name}". Known: ${items.map((item) => item.name).join(", ") || "none"}`);
    }
    return found;
}

function dayOf(transaction: Transaction): string {
    return transaction.occurredAt.slice(0, 10);
}

const MONTHLY: Record<Cadence, number> = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };

export function buildServer(reader: Reader): McpServer {
    const server = new McpServer(
        { name: "lofit", version: "1.0.0" },
        {
            instructions:
                `lofit is the user's personal net-worth and spending tracker. All amounts are in ${reader.currency} unless a currency is given next to them. ` +
                "Expenses and income are positive numbers in summaries; in transaction rows a negative amount leaves the account. " +
                "Start with get_overview to learn the account, tag and group names the other tools accept. " +
                "Totals come back already computed: prefer them over adding up rows yourself. The data is read-only.",
        },
    );

    server.registerTool(
        "get_overview",
        {
            title: "Overview",
            description:
                "Net worth right now, split by group and account, plus the tag names, the base currency, today's date and the period the transaction history covers. Call this first.",
            annotations: readOnly,
        },
        async () => {
            const [{ accounts, groups }, holdings, tags, transactions] = await Promise.all([
                loadAccounts(reader),
                loadHoldings(reader),
                loadTags(reader),
                listTransactions(reader.userId, reader.currency),
            ]);
            const items = netWorthItems(accounts, holdings);

            return reply({
                today: today(),
                currency: reader.currency,
                netWorth: money(sumItems(items)),
                groups: netWorthGroups(items, groups).map((entry) => ({
                    name: entry.group.name,
                    total: money(entry.total),
                    accounts: accounts
                        .filter((account) => account.groupId === entry.group.id)
                        .map((account) => ({
                            name: account.name,
                            balance: money(account.balance),
                            ...(account.currency === reader.currency
                                ? {}
                                : { held: { amount: money(account.nativeBalance), currency: account.currency } }),
                            holdingsValue: money(
                                sumItems(items.filter((item) => holdings.some((held) => held.id === item.id && held.accountId === account.id))),
                            ),
                        })),
                })),
                tags: {
                    expense: tags.filter((tag) => tag.kind === "expense").map((tag) => tag.name),
                    income: tags.filter((tag) => tag.kind === "income").map((tag) => tag.name),
                },
                transactions: {
                    count: transactions.length,
                    first: transactions.at(-1) ? dayOf(transactions.at(-1)!) : null,
                    last: transactions[0] ? dayOf(transactions[0]) : null,
                },
            });
        },
    );

    server.registerTool(
        "get_spending",
        {
            title: "Spending summary",
            description:
                "Expenses, income and net for a date range, broken down by tag, month, account or payee. Transfers between own accounts are left out. Defaults to the current month by tag. Tag rows carry the monthly budget when one is set.",
            inputSchema: {
                from: day.optional().describe("First day, inclusive. Defaults to the first of the current month."),
                to: day.optional().describe("Last day, inclusive. Defaults to today."),
                group_by: z.enum(["tag", "month", "account", "payee"]).default("tag"),
                tag: z.string().optional().describe("Only entries carrying this tag"),
                account: z.string().optional().describe("Only entries on this account"),
            },
            annotations: readOnly,
        },
        async (input) => {
            const [{ accounts }, tags, budgets, all] = await Promise.all([
                loadAccounts(reader),
                loadTags(reader),
                loadBudgets(reader),
                listTransactions(reader.userId, reader.currency),
            ]);
            const from = input.from ?? `${today().slice(0, 7)}-01`;
            const to = input.to ?? today();
            const tagId = input.tag ? named(tags, input.tag, "tag").id : undefined;
            const accountId = input.account ? named(accounts, input.account, "account").id : undefined;
            const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
            const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
            const limits = new Map(budgets.map((budget) => [tagNames.get(budget.tagId), budget.limit]));

            const rows = new Map<string, { label: string; expenses: number; income: number; count: number }>();
            let expenses = 0;
            let income = 0;

            for (const transaction of all) {
                if (transaction.kind === "transfer") continue;
                const on = dayOf(transaction);
                if (on < from || on > to) continue;
                if (tagId && !transaction.tagIds.includes(tagId)) continue;
                if (accountId && transaction.accountId !== accountId) continue;

                const primary = primaryTagId(transaction);
                const label =
                    input.group_by === "month"
                        ? on.slice(0, 7)
                        : input.group_by === "account"
                          ? (accountNames.get(transaction.accountId) ?? "Unknown")
                          : input.group_by === "payee"
                            ? transaction.name.trim()
                            : ((primary && tagNames.get(primary)) ?? "Untagged");
                const key = label.toLowerCase();
                const row = rows.get(key) ?? { label, expenses: 0, income: 0, count: 0 };
                const amount = Math.abs(transaction.amount);
                if (transaction.kind === "expense") {
                    row.expenses += amount;
                    expenses += amount;
                } else {
                    row.income += amount;
                    income += amount;
                }
                row.count += 1;
                rows.set(key, row);
            }

            const sorted = [...rows.values()].sort((one, other) =>
                input.group_by === "month"
                    ? one.label.localeCompare(other.label)
                    : other.expenses + other.income - (one.expenses + one.income),
            );
            const shown = sorted.slice(0, 60);

            return reply({
                from,
                to,
                currency: reader.currency,
                expenses: money(expenses),
                income: money(income),
                net: money(income - expenses),
                by: input.group_by,
                rows: shown.map((row) => {
                    const limit = input.group_by === "tag" ? limits.get(row.label) : undefined;
                    return {
                        [input.group_by]: row.label,
                        expenses: money(row.expenses),
                        income: money(row.income),
                        entries: row.count,
                        ...(limit === undefined ? {} : { monthlyBudget: money(limit) }),
                    };
                }),
                ...(sorted.length > shown.length ? { rowsLeftOut: sorted.length - shown.length } : {}),
            });
        },
    );

    server.registerTool(
        "search_transactions",
        {
            title: "Search transactions",
            description:
                "Individual ledger entries matching the filters, newest first by default. Returns the number matched and their summed amount even when only some rows fit the limit. Use get_spending for totals and breakdowns.",
            inputSchema: {
                query: z.string().optional().describe("Text the entry name contains"),
                from: day.optional(),
                to: day.optional(),
                tag: z.string().optional(),
                account: z.string().optional().describe("Entries on this account, either side of a transfer"),
                kind: z.enum(TRANSACTION_KINDS).optional(),
                min_amount: z.number().nonnegative().optional().describe("Smallest absolute amount"),
                max_amount: z.number().nonnegative().optional().describe("Largest absolute amount"),
                sort: z.enum(["newest", "oldest", "largest"]).default("newest"),
                limit: z.number().int().min(1).max(200).default(50),
            },
            annotations: readOnly,
        },
        async (input) => {
            const [{ accounts }, tags, all] = await Promise.all([
                loadAccounts(reader),
                loadTags(reader),
                listTransactions(reader.userId, reader.currency),
            ]);
            const tagId = input.tag ? named(tags, input.tag, "tag").id : undefined;
            const accountId = input.account ? named(accounts, input.account, "account").id : undefined;
            const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
            const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
            const query = input.query?.trim().toLowerCase();

            const matched = all.filter((transaction) => {
                const on = dayOf(transaction);
                const size = Math.abs(transaction.amount) / 100;
                if (input.from && on < input.from) return false;
                if (input.to && on > input.to) return false;
                if (input.kind && transaction.kind !== input.kind) return false;
                if (query && !transaction.name.toLowerCase().includes(query)) return false;
                if (tagId && !transaction.tagIds.includes(tagId)) return false;
                if (accountId && transaction.accountId !== accountId && transaction.toAccountId !== accountId) return false;
                if (input.min_amount !== undefined && size < input.min_amount) return false;
                if (input.max_amount !== undefined && size > input.max_amount) return false;
                return true;
            });

            if (input.sort === "oldest") matched.reverse();
            if (input.sort === "largest") matched.sort((one, other) => Math.abs(other.amount) - Math.abs(one.amount));

            return reply({
                currency: reader.currency,
                matched: matched.length,
                total: money(matched.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0)),
                transactions: matched.slice(0, input.limit).map((transaction) => ({
                    date: dayOf(transaction),
                    name: transaction.name,
                    kind: transaction.kind,
                    amount: money(transaction.amount),
                    account: accountNames.get(transaction.accountId) ?? "Unknown",
                    ...(transaction.toAccountId ? { toAccount: accountNames.get(transaction.toAccountId) ?? "Unknown" } : {}),
                    tags: transaction.tagIds.flatMap((id) => tagNames.get(id) ?? []),
                    ...(transaction.original
                        ? { paid: { amount: money(transaction.original.amount), currency: transaction.original.currency } }
                        : {}),
                })),
            });
        },
    );

    server.registerTool(
        "get_net_worth_trend",
        {
            title: "Net worth trend",
            description:
                "Net worth over time from daily snapshots, for everything or one group. Returns the closing value of each day, week or month and the change over the range.",
            inputSchema: {
                from: day.optional().describe("Defaults to the first snapshot"),
                to: day.optional().describe("Defaults to today"),
                interval: z.enum(["day", "week", "month"]).optional().describe("Defaults to whatever keeps the series short"),
                group: z.string().optional().describe("One group, such as Cash or Investments"),
            },
            annotations: readOnly,
        },
        async (input) => {
            const [{ groups }, days] = await Promise.all([
                loadAccounts(reader),
                loadSnapshots(reader, input.from, input.to),
            ]);
            const groupId = input.group ? named(groups, input.group, "group").id : undefined;

            const series = days.map((snapshot) => ({
                day: snapshot.day,
                total: snapshot.groups
                    .filter((entry) => !groupId || entry.groupId === groupId)
                    .reduce((sum, entry) => sum + entry.amount, 0),
            }));

            const span = series.length;
            const interval = input.interval ?? (span <= 62 ? "day" : span <= 400 ? "week" : "month");
            const bucket = (on: string) =>
                interval === "day"
                    ? on
                    : interval === "month"
                      ? on.slice(0, 7)
                      : String(Math.floor((Date.parse(on) / 86_400_000 + 3) / 7));

            const points: typeof series = [];
            for (const point of series) {
                const last = points.at(-1);
                if (last && bucket(last.day) === bucket(point.day)) points[points.length - 1] = point;
                else points.push(point);
            }

            const first = series[0];
            const last = series.at(-1);
            const change = first && last ? last.total - first.total : 0;

            return reply({
                currency: reader.currency,
                scope: input.group ?? "everything",
                interval,
                from: first?.day ?? null,
                to: last?.day ?? null,
                start: first ? money(first.total) : null,
                end: last ? money(last.total) : null,
                change: money(change),
                changePct: first && first.total !== 0 ? Math.round((change / Math.abs(first.total)) * 10000) / 100 : null,
                points: points.slice(-500).map((point) => ({ day: point.day, total: money(point.total) })),
            });
        },
    );

    server.registerTool(
        "get_investments",
        {
            title: "Investments",
            description:
                "Every holding with quantity, current value, what was paid for it, gain and share of the portfolio, plus portfolio totals. Optionally the most recent buys and sells.",
            inputSchema: {
                include_trades: z.boolean().default(false).describe("Also return the latest 100 trades"),
            },
            annotations: readOnly,
        },
        async (input) => {
            const [{ accounts }, holdings, trades] = await Promise.all([
                loadAccounts(reader),
                loadHoldings(reader),
                input.include_trades ? loadTrades(reader, 100) : [],
            ]);
            const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
            const symbols = new Map(holdings.map((holding) => [holding.id, holding.symbol]));
            const value = holdings.reduce((sum, holding) => sum + holdingValue(holding), 0);
            const cost = holdings.reduce((sum, holding) => sum + holding.cost, 0);

            return reply({
                currency: reader.currency,
                value: money(value),
                cost: money(cost),
                gain: money(value - cost),
                gainPct: cost === 0 ? null : Math.round(((value - cost) / Math.abs(cost)) * 10000) / 100,
                holdings: holdings
                    .map((holding) => ({ holding, worth: holdingValue(holding), gain: holdingGain(holding) }))
                    .sort((one, other) => other.worth - one.worth)
                    .map(({ holding, worth, gain }) => ({
                        symbol: holding.symbol,
                        name: holding.name,
                        type: holding.type,
                        account: accountNames.get(holding.accountId) ?? "Unknown",
                        quantity: holding.quantity,
                        price: money(holding.price),
                        value: money(worth),
                        cost: money(holding.cost),
                        gain: money(gain.amount),
                        gainPct: gain.pct,
                        sharePct: value === 0 ? 0 : Math.round((worth / value) * 1000) / 10,
                        heldSince: holding.heldSince,
                        ...(holding.pricedAt ? { pricedAt: holding.pricedAt } : {}),
                    })),
                ...(input.include_trades
                    ? {
                          trades: trades.map((trade) => ({
                              date: trade.day,
                              symbol: symbols.get(trade.holdingId) ?? "Unknown",
                              side: trade.side,
                              source: trade.source,
                              quantity: trade.quantity,
                              price: { amount: money(trade.price), currency: trade.currency },
                              cost: money(trade.cost),
                          })),
                      }
                    : {}),
            });
        },
    );

    server.registerTool(
        "get_recurring",
        {
            title: "Recurring entries",
            description:
                "Subscriptions, bills, salary and other entries that repeat, with cadence and next due date, plus scheduled investment buys and what the active ones add up to per month.",
            annotations: readOnly,
        },
        async () => {
            const [{ accounts }, tags, { recurring, buys }] = await Promise.all([
                loadAccounts(reader),
                loadTags(reader),
                loadRecurring(reader),
            ]);
            const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
            const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
            const monthly = (kind: string) =>
                Math.round(
                    recurring
                        .filter((item) => item.kind === kind && !item.paused)
                        .reduce((sum, item) => sum + Math.abs(item.shown) * MONTHLY[item.cadence], 0),
                );

            return reply({
                currency: reader.currency,
                monthlyExpenses: money(monthly("expense")),
                monthlyIncome: money(monthly("income")),
                recurring: recurring.map((item) => ({
                    name: item.name,
                    kind: item.kind,
                    amount: money(Math.abs(item.shown)),
                    cadence: item.cadence,
                    nextDue: item.nextDue,
                    paused: item.paused,
                    account: accountNames.get(item.accountId) ?? "Unknown",
                    ...(item.toAccountId ? { toAccount: accountNames.get(item.toAccountId) ?? "Unknown" } : {}),
                    tags: item.tagIds.flatMap((id) => tagNames.get(id) ?? []),
                })),
                buys: buys.map((buy) => ({
                    symbol: buy.symbol,
                    name: buy.name,
                    ...(buy.amount === undefined ? {} : { amount: { amount: money(buy.amount), currency: buy.currency } }),
                    ...(buy.quantity === undefined ? {} : { quantity: buy.quantity }),
                    cadence: buy.cadence,
                    nextDue: buy.nextDue,
                    paused: buy.paused,
                    account: accountNames.get(buy.accountId) ?? "Unknown",
                })),
            });
        },
    );

    return server;
}
