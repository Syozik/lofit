import { currencyFormat, wholeAmount } from "./intl";
import { amountFor } from "./transaction";
import { byRecency, displayCurrency, forAccounts, holdingGain, periodOf, withSymbol } from "@lofit/domain";
import type { Account, AccountChange, AssetType, Currency, Holding, Recurring, Trade, Transaction } from "@lofit/domain";

const timeFormat = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

export const dayFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

function sameDay(one: Date, other: Date): boolean {
    return one.toDateString() === other.toDateString();
}

export function formatSync(instant: string): string {
    const when = new Date(instant);
    return sameDay(when, new Date())
        ? `today ${timeFormat.format(when)}`
        : dateTimeFormat.format(when).replace(",", "");
}

export function accountChangeLabel(change: AccountChange, currency?: Currency): string {
    const rounded = wholeAmount(change.amount);
    return `${change.amount < 0 ? "−" : "+"}${withSymbol(rounded, currency)} ${change.period}`;
}

export function inOwnCurrency(account: Account): boolean {
    return account.currency !== displayCurrency();
}

export function syncNote(account: Pick<Account, "lastSyncedAt" | "statedAt">): string | null {
    if (account.statedAt) return `You updated ${formatSync(account.statedAt)}`;
    return account.lastSyncedAt ? `Last sync ${formatSync(account.lastSyncedAt)}` : null;
}

export function recentEntries(transactions: readonly Transaction[], accountId: string, count = 4): Transaction[] {
    return historyByMonth(forAccounts(transactions, new Set([accountId])), accountId)
        .flatMap((month) => month.entries)
        .slice(0, count);
}

export type DueLine = { id: string; name: string; day: string; amount: number };

export function upcomingFor(recurring: readonly Recurring[], accountId: string, count = 2): DueLine[] {
    return recurring
        .filter((item) => !item.paused && (item.accountId === accountId || item.toAccountId === accountId))
        .sort((one, other) => (one.nextDue < other.nextDue ? -1 : one.nextDue > other.nextDue ? 1 : 0))
        .slice(0, count)
        .map((item) => {
            const incoming = item.kind === "income" || (item.kind === "transfer" && item.toAccountId === accountId);
            return { id: item.id, name: item.name, day: item.nextDue, amount: incoming ? Math.abs(item.shown) : -Math.abs(item.shown) };
        });
}

export function detailLines(account: Account): readonly { label: string; value: string }[] {
    const lines = [...(account.details ?? [])];
    if (account.lastSyncedAt)
        lines.push({ label: "Last sync", value: formatSync(account.lastSyncedAt) });
    if (account.statedAt) lines.push({ label: "You updated", value: formatSync(account.statedAt) });
    return lines;
}

const shareFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const unitFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

export function inCurrency(holding: Pick<Holding, "currency">, amount: number): string {
    return currencyFormat(holding.currency).format(amount / 100);
}

export function formatUnits(holding: Holding): string {
    const format = holding.type === "crypto" ? unitFormat : shareFormat;
    return `${format.format(holding.quantity)} × ${inCurrency(holding, holding.nativePrice)}`;
}

export function signedWholeMoney(amount: number): string {
    return `${amount < 0 ? "−" : "+"}${withSymbol(wholeAmount(amount))}`;
}

export function tradeUnits(trade: Pick<Trade, "quantity" | "price" | "currency">, type: AssetType): string {
    const format = type === "crypto" ? unitFormat : shareFormat;
    return `${format.format(trade.quantity)} × ${inCurrency(trade, trade.price)}`;
}

export function tradeNote(trade: Pick<Trade, "side" | "source">): string {
    if (trade.side === "sell") return "Sold";
    if (trade.source === "opening") return "Before tracking";
    return trade.source === "recurring" ? "Repeating buy" : "Bought";
}

export function gainLabel(holding: Pick<Holding, "quantity" | "price" | "cost">): { text: string; favourable: boolean } {
    const gain = holdingGain(holding);
    const sign = gain.amount < 0 ? "−" : "+";
    return {
        text: `${signedWholeMoney(gain.amount)} · ${sign}${Math.abs(gain.pct).toFixed(1)}%`,
        favourable: gain.favourable,
    };
}

export function tradeGainLabel(trade: Pick<Trade, "quantity" | "cost">, holding: Pick<Holding, "price">) {
    return gainLabel({ quantity: trade.quantity, price: holding.price, cost: trade.cost });
}

export function latestPricing(holdings: readonly Holding[]): string | undefined {
    return holdings
        .map((holding) => holding.pricedAt)
        .filter((stamp): stamp is string => stamp !== undefined)
        .sort()
        .at(-1);
}

export type HistoryMonth = {
    period: string;
    net: number;
    entries: Transaction[];
};

export function historyByMonth(
    transactions: readonly Transaction[],
    accountId: string,
): HistoryMonth[] {
    const months: HistoryMonth[] = [];
    for (const transaction of byRecency(transactions)) {
        const period = periodOf(transaction.occurredAt);
        let month = months[months.length - 1];
        if (!month || month.period !== period) {
            month = { period, net: 0, entries: [] };
            months.push(month);
        }
        month.entries.push(transaction);
        month.net += amountFor(transaction, accountId);
    }
    return months;
}

export function parseAmount(input: string): number | undefined {
    const typed = input.replace(",", ".").replace(/[−–—]/g, "-");
    const value = Number.parseFloat(typed);
    return Number.isFinite(value) ? value : undefined;
}

export function parsePositive(input: string): number | undefined {
    const value = Number.parseFloat(input.replace(",", "."));
    return Number.isFinite(value) && value > 0 ? value : undefined;
}
