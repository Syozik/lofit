import { rangeWindow } from "./history";
import type { DayWindow, HistoryRange } from "./history";
import { cents } from "./money";
import type { Cents } from "./money";
import type { Delta } from "./snapshot";
import type { AssetType } from "./types";

export const ANALYSIS_RANGES = ["1d", "1w", "1m", "6m", "1y", "custom"] as const satisfies readonly HistoryRange[];

export type AnalysisRange = (typeof ANALYSIS_RANGES)[number];

export const ANALYSIS_YEARS_BACK = 5;

const DAY_MS = 86_400_000;
const MAX_POINTS = 180;

export function analysisBounds(today: string): DayWindow {
    const from = new Date(`${today}T00:00:00Z`);
    from.setUTCFullYear(from.getUTCFullYear() - ANALYSIS_YEARS_BACK);
    return { from: from.toISOString().slice(0, 10), to: today };
}

export function analysisWindow(
    range: AnalysisRange,
    today: string,
    custom?: { from?: string | undefined; to?: string | undefined },
): DayWindow {
    if (range === "custom") {
        const bounds = analysisBounds(today);
        const to = custom?.to && custom.to < today ? custom.to : today;
        const from = custom?.from && custom.from > bounds.from ? custom.from : bounds.from;
        return from < to ? { from, to } : { from: new Date(Date.parse(to) - DAY_MS).toISOString().slice(0, 10), to };
    }
    return { from: rangeWindow(range, today).from ?? today, to: today };
}

export interface PositionSeries {
    symbol: string;
    name: string;
    type: AssetType;
    value: Cents;
    prices: readonly number[] | null;
    units: readonly number[];
    since?: string;
}

export interface Mover {
    symbol: string;
    name: string;
    type: AssetType;
    value: Cents;
    pct: number | null;
    amount: Cents;
    since?: string;
}

export interface PerformanceLine {
    symbol: string;
    values: number[];
}

export interface PortfolioAnalysis {
    from: string;
    to: string;
    change: Delta;
    movers: Mover[];
    days: string[];
    portfolio: number[];
    lines: PerformanceLine[];
    drawdown: number[];
}

function rounded(value: number): number {
    return Math.round(value * 100) / 100;
}

function sampled(length: number): number[] {
    const step = Math.max(1, Math.ceil((length - 1) / MAX_POINTS));
    const kept: number[] = [];
    for (let index = 0; index < length; index += 1) {
        if (index === 0 || (length - 1 - index) % step === 0) kept.push(index);
    }
    return kept;
}

type Merged = Mover & { gained: number; prices: readonly number[] | null };

export function analysePortfolio(days: readonly string[], positions: readonly PositionSeries[]): PortfolioAnalysis {
    const length = days.length;
    const gains = new Array<number>(length).fill(0);
    const held = new Array<number>(length).fill(0);
    const bySymbol = new Map<string, Merged>();

    for (const position of positions) {
        const merged = bySymbol.get(position.symbol) ?? {
            symbol: position.symbol,
            name: position.name,
            type: position.type,
            value: cents(0),
            pct: null,
            amount: cents(0),
            gained: 0,
            prices: null,
        };
        merged.value = cents(merged.value + position.value);
        bySymbol.set(position.symbol, merged);

        const prices = position.prices;
        if (!prices) continue;
        if (!merged.prices) {
            merged.prices = prices;
            if (position.since) merged.since = position.since;
        }

        for (let index = 1; index < length; index += 1) {
            const units = position.units[index - 1] ?? 0;
            const before = prices[index - 1] ?? 0;
            const gain = units * ((prices[index] ?? before) - before);
            gains[index] = (gains[index] ?? 0) + gain;
            held[index] = (held[index] ?? 0) + units * before;
            merged.gained += gain;
        }
    }

    const index: number[] = [];
    const drawdown: number[] = [];
    let peak = 100;
    for (let at = 0; at < length; at += 1) {
        const previous = index[at - 1] ?? 100;
        const base = held[at] ?? 0;
        const level = at === 0 ? 100 : previous * (1 + (base > 0 ? (gains[at] ?? 0) / base : 0));
        index.push(level);
        peak = Math.max(peak, level);
        drawdown.push((level / peak - 1) * 100);
    }

    const kept = sampled(length);
    const lines: PerformanceLine[] = [];
    const movers: Mover[] = [];
    let total = 0;

    for (const { gained, prices, ...mover } of bySymbol.values()) {
        const first = prices?.[0] ?? 0;
        const last = prices?.[length - 1] ?? 0;
        if (prices && first > 0 && length > 1) {
            mover.pct = rounded((last / first - 1) * 100);
            lines.push({ symbol: mover.symbol, values: kept.map((at) => rounded(((prices[at] ?? first) / first) * 100)) });
        }
        mover.amount = cents(Math.round(gained));
        total += gained;
        movers.push(mover);
    }

    movers.sort((one, other) => (other.pct ?? -Infinity) - (one.pct ?? -Infinity) || other.amount - one.amount);

    const amount = cents(Math.round(total));
    return {
        from: days[0] ?? "",
        to: days[length - 1] ?? "",
        change: { amount, pct: rounded((index[length - 1] ?? 100) - 100), favourable: amount >= 0 },
        movers,
        days: kept.map((at) => days[at] ?? ""),
        portfolio: kept.map((at) => rounded(index[at] ?? 100)),
        lines,
        drawdown: kept.map((at) => rounded(drawdown[at] ?? 0)),
    };
}

export type MoverOrder = "pct" | "amount";

export function orderMovers(movers: readonly Mover[], order: MoverOrder): Mover[] {
    const measure = (mover: Mover) => (mover.pct === null ? -Infinity : order === "amount" ? mover.amount : mover.pct);
    return [...movers].sort((one, other) => measure(other) - measure(one) || other.amount - one.amount);
}

export function deepestDrawdown(analysis: Pick<PortfolioAnalysis, "days" | "drawdown">): { pct: number; day: string } | undefined {
    let deepest: { pct: number; day: string } | undefined;
    analysis.drawdown.forEach((pct, at) => {
        if (pct < (deepest?.pct ?? -0.005)) deepest = { pct, day: analysis.days[at] ?? "" };
    });
    return deepest;
}
