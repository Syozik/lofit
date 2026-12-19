import type { Insight } from "@lofit/domain";
import { and, desc, eq, inArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { db } from "../db/client";
import { holdings, insights } from "../db/schema";
import { anthropic } from "../imports/extract";
import { requestedWindow, today } from "../prices/analysis";
import type { AnalysisRequest } from "../prices/analysis";
import { priceHistory } from "../prices/history";
import { spend } from "../quota";
import { explain } from "./explain";
import type { Subject } from "./explain";

const INSIGHTS_PER_DAY = 20;
const AT_ONCE = 3;
const STALE_MS = 6 * 60_000;
const KEPT = 300;

const LIMIT_MESSAGE = "That's today's limit for news analysis. Try again tomorrow.";

type Row = typeof holdings.$inferSelect;

function toInsight(row: typeof insights.$inferSelect): Insight {
    const stalled = row.status === "pending" && Date.now() - row.requestedAt.getTime() > STALE_MS;
    const insight: Insight = {
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        range: row.range,
        from: row.fromDay,
        to: row.toDay,
        movePct: row.movePct,
        currency: row.currency,
        status: stalled ? "failed" : row.status,
        drivers: row.drivers,
        requestedAt: row.requestedAt.toISOString(),
    };

    if (row.summary) insight.summary = row.summary;
    if (row.outlook) insight.outlook = row.outlook;
    if (row.confidence) insight.confidence = row.confidence;

    return insight;
}

export async function listInsights(userId: string): Promise<Insight[]> {
    const rows = await db
        .select()
        .from(insights)
        .where(eq(insights.userId, userId))
        .orderBy(desc(insights.requestedAt))
        .limit(KEPT);
    return rows.map(toInsight);
}

async function nativeMove(
    row: Row,
    request: AnalysisRequest,
    base: string,
): Promise<{ pct: number; currency: string; from: string } | null> {
    if (!row.quote) return null;
    const native = row.nativePrice ?? 0;

    if (request.range === "1d") {
        if (!row.previousClose || native <= 0) return null;
        return { pct: (native / row.previousClose - 1) * 100, currency: row.currency ?? base, from: requestedWindow(request).from };
    }

    const window = requestedWindow(request);
    const history = await priceHistory(row.quote, row.heldSince, base);
    const points = history?.points ?? [];
    const from = row.heldSince > window.from ? row.heldSince : window.from;
    const before = points.filter((point) => point.day <= from);
    const within = points.filter((point) => point.day <= window.to);
    const start = before[before.length - 1] ?? points[0];
    const end = window.to === today() && native > 0 ? native : within[within.length - 1]?.price;
    if (!history || !start || !end || start.price <= 0) return null;

    return { pct: (end / start.price - 1) * 100, currency: history.currency, from };
}

async function settle(subject: Subject, id: string): Promise<void> {
    const asked = eq(insights.id, id);

    try {
        const explained = await explain(subject, today());
        await db.update(insights).set({ status: "done", ...explained }).where(asked);
    } catch (error) {
        console.error(`insight for ${subject.symbol} failed`, error);
        await db.update(insights).set({ status: "failed" }).where(asked);
    }
}

async function settleAll(asked: readonly { subject: Subject; id: string }[]): Promise<void> {
    const waiting = [...asked];
    const worker = async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
            await settle(next.subject, next.id);
        }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, waiting.length) }, worker));
}

export async function requestInsights(
    userId: string,
    base: string,
    request: AnalysisRequest & { symbols: readonly string[] },
): Promise<Insight[]> {
    anthropic("News analysis");

    const window = requestedWindow(request);
    const rows = await db
        .select()
        .from(holdings)
        .where(and(eq(holdings.userId, userId), inArray(holdings.symbol, [...new Set(request.symbols)])));

    const quoted = new Map<string, Row>();
    for (const row of rows) if (row.quote && !quoted.has(row.symbol)) quoted.set(row.symbol, row);

    const subjects = (
        await Promise.all(
            [...quoted.values()].map(async (row): Promise<Subject[]> => {
                const move = await nativeMove(row, request, base);
                if (!move || !row.quote) return [];
                return [
                    {
                        symbol: row.symbol,
                        name: row.name,
                        type: row.type,
                        quote: row.quote,
                        currency: move.currency,
                        movePct: Math.round(move.pct * 100) / 100,
                        from: move.from,
                        to: window.to,
                        session: request.range === "1d",
                    },
                ];
            }),
        )
    ).flat();

    if (subjects.length === 0) {
        throw new HTTPException(422, { message: "None of these holdings has a market price to explain" });
    }
    spend(`insights:${userId}`, INSIGHTS_PER_DAY, 86_400_000, LIMIT_MESSAGE, subjects.length);

    const requestedAt = new Date();
    const saved = await db
        .insert(insights)
        .values(
            subjects.map((subject) => ({
                userId,
                symbol: subject.symbol,
                name: subject.name,
                range: request.range,
                fromDay: subject.from,
                toDay: subject.to,
                movePct: subject.movePct,
                currency: subject.currency,
                status: "pending" as const,
                requestedAt,
            })),
        )
        .returning();

    const asked = saved.flatMap((row) => {
        const subject = subjects.find((one) => one.symbol === row.symbol);
        return subject ? [{ subject, id: row.id }] : [];
    });
    void settleAll(asked).catch((error: unknown) => console.error("insights failed", error));

    return saved.map(toInsight);
}
