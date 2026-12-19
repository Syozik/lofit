import { analysePortfolio, analysisWindow, holdingValue } from "@lofit/domain";
import type { AnalysisRange, DayWindow, PortfolioAnalysis, PositionSeries, QuoteRef } from "@lofit/domain";
import { and, eq, gt } from "drizzle-orm";
import { db } from "../db/client";
import { toHolding } from "../db/mappers";
import { holdingTrades, holdings } from "../db/schema";
import { viewFor } from "../db/view";
import { ensureRatesSince, priceHistory } from "./history";
import { dailyPerEuro, daysFrom, forwardFill } from "./portfolio";

const DUST = 1e-9;

const BENCHMARK: { name: string; quote: QuoteRef } = {
    name: "S&P 500",
    quote: { source: "yahoo", symbol: "^GSPC" },
};

type Row = typeof holdings.$inferSelect;

type Traded = Pick<typeof holdingTrades.$inferSelect, "holdingId" | "side" | "day" | "quantity">;

export type AnalysisRequest = { range: AnalysisRange; from?: string | undefined; to?: string | undefined };

export function today(): string {
    return new Date().toISOString().slice(0, 10);
}

export function requestedWindow(request: AnalysisRequest): DayWindow {
    return analysisWindow(request.range, today(), request);
}

function sessionPrices(row: Row, live: number): number[] | null {
    const native = row.nativePrice ?? 0;
    if (!row.quote || !row.previousClose || native <= 0) return null;
    return [live * (row.previousClose / native), live];
}

async function basePrices(
    quote: QuoteRef | null,
    heldSince: string,
    days: readonly string[],
    base: string,
    live?: number,
): Promise<{ prices: number[]; since?: string } | null> {
    if (!quote) return null;

    const history = await priceHistory(quote, heldSince, base);
    const first = history?.points[0];
    const start = days[0];
    if (!history || !first || !start) return null;

    let prices = forwardFill(
        history.points.map((point) => ({ key: point.day, value: point.price })),
        days,
        first.price,
    );

    if (history.currency !== base) {
        await ensureRatesSince(history.currency, start);
        const [from, to] = await Promise.all([dailyPerEuro(history.currency, days), dailyPerEuro(base, days)]);
        if (!from || !to) return null;
        prices = prices.map((close, index) => (close / (from[index] ?? 1)) * (to[index] ?? 1));
    }

    if (live !== undefined && days[days.length - 1] === today()) prices[prices.length - 1] = live;

    const since = first.day > heldSince ? first.day : heldSince;
    return { prices, ...(since > start ? { since } : {}) };
}

function unitsHeld(row: Row, trades: readonly Traded[], days: readonly string[]): number[] {
    const latestFirst = [...trades].sort((one, other) => (one.day < other.day ? 1 : -1));
    const units = new Array<number>(days.length).fill(0);
    let quantity = row.quantity;
    let next = 0;

    for (let index = days.length - 1; index >= 0; index -= 1) {
        const day = days[index] ?? "";
        for (let trade = latestFirst[next]; trade && trade.day > day; trade = latestFirst[next]) {
            quantity += trade.side === "buy" ? -trade.quantity : trade.quantity;
            next += 1;
        }
        units[index] = day < row.heldSince || quantity < DUST ? 0 : quantity;
    }

    return units;
}

export async function portfolioAnalysis(
    userId: string,
    base: string,
    request: AnalysisRequest,
): Promise<PortfolioAnalysis> {
    const window = requestedWindow(request);
    const days = daysFrom(window.from, window.to);

    const [rows, view] = await Promise.all([
        db.select().from(holdings).where(eq(holdings.userId, userId)),
        viewFor(userId, base),
    ]);
    const held = rows.map((row) => ({ row, holding: toHolding(row, view) }));

    if (request.range === "1d") {
        return analysePortfolio(
            days,
            held.map(({ row, holding }) => ({
                symbol: row.symbol,
                name: row.name,
                type: row.type,
                value: holdingValue(holding),
                prices: sessionPrices(row, holding.price),
                units: days.map(() => row.quantity),
            })),
        );
    }

    const trades = await db
        .select({
            holdingId: holdingTrades.holdingId,
            side: holdingTrades.side,
            day: holdingTrades.day,
            quantity: holdingTrades.quantity,
        })
        .from(holdingTrades)
        .where(and(eq(holdingTrades.userId, userId), gt(holdingTrades.day, window.from)));
    const tradesOf = new Map<string, Traded[]>();
    for (const trade of trades) tradesOf.set(trade.holdingId, [...(tradesOf.get(trade.holdingId) ?? []), trade]);

    await ensureRatesSince(base, window.from);

    const positions = await Promise.all(
        held.map(async ({ row, holding }): Promise<PositionSeries> => {
            const series = await basePrices(row.quote, row.heldSince, days, base, holding.price);
            return {
                symbol: row.symbol,
                name: row.name,
                type: row.type,
                value: holdingValue(holding),
                prices: series?.prices ?? null,
                units: unitsHeld(row, tradesOf.get(row.id) ?? [], days),
                ...(series?.since ? { since: series.since } : {}),
            };
        }),
    );

    const market = await basePrices(BENCHMARK.quote, window.from, days, base).catch(() => null);

    return analysePortfolio(days, positions, {
        name: BENCHMARK.name,
        prices: market && !market.since ? market.prices : null,
    });
}
