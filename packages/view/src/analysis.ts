import type { Insight, Mover, MoverOrder, PortfolioAnalysis } from "@lofit/domain";
import type { LinePoint } from "./chart";

export type ChartSeries = {
    symbol: string;
    slot: number;
    points: LinePoint[];
};

export type PerformanceChart = {
    portfolio: LinePoint[];
    series: ChartSeries[];
    benchmark?: { name: string; points: LinePoint[] };
};

function pointsOf(analysis: Pick<PortfolioAnalysis, "days">, values: readonly (number | null)[]): LinePoint[] {
    return values.flatMap((value, at) => (value === null ? [] : [{ t: Date.parse(analysis.days[at] ?? ""), value }]));
}

export function performanceChart(
    analysis: Pick<PortfolioAnalysis, "days" | "portfolio" | "lines" | "benchmark">,
    slots: readonly (string | null)[],
): PerformanceChart {
    const lines = new Map(analysis.lines.map((line) => [line.symbol, line.values]));

    return {
        portfolio: pointsOf(analysis, analysis.portfolio),
        series: slots.flatMap((symbol, slot) => {
            const values = symbol ? lines.get(symbol) : undefined;
            return symbol && values ? [{ symbol, slot, points: pointsOf(analysis, values) }] : [];
        }),
        ...(analysis.benchmark
            ? { benchmark: { name: analysis.benchmark.name, points: pointsOf(analysis, analysis.benchmark.values) } }
            : {}),
    };
}

export function percentTick(step: number): (value: number) => string {
    const digits = [0, 1, 2].find((count) => Math.abs(Number(step.toFixed(count)) - step) < 1e-9) ?? 2;
    return (value) => {
        const shown = Math.abs(value).toFixed(digits);
        return Number(shown) === 0 ? "0%" : `${value < 0 ? "−" : "+"}${shown}%`;
    };
}

export function moverMeasure(mover: Mover, order: MoverOrder): number | null {
    return order === "amount" ? (mover.pct === null ? null : mover.amount) : mover.pct;
}

export type BarFrame = {
    reach: number;
    diverging: boolean;
};

export function barFrame(values: readonly (number | null)[]): BarFrame {
    const known = values.filter((value): value is number => value !== null);
    return {
        reach: Math.max(0, ...known.map((value) => Math.abs(value))),
        diverging: known.some((value) => value < 0),
    };
}

export function barSpan(value: number, { reach, diverging }: BarFrame): { start: number; length: number } {
    const length = reach === 0 ? 0 : (Math.abs(value) / reach) * (diverging ? 50 : 100);
    return { start: !diverging ? 0 : value < 0 ? 50 - length : 50, length };
}

const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const longDay = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

export function periodLabel(from: string, to: string, session = false): string {
    const thisYear = new Date().toISOString().slice(0, 4);
    const format = from.slice(0, 4) === thisYear && to.slice(0, 4) === thisYear ? shortDay : longDay;
    if (session) return `Session of ${format.format(new Date(to))}`;
    return `${format.format(new Date(from))} – ${format.format(new Date(to))}`;
}

export function insightPeriod(insight: Pick<Insight, "range" | "from" | "to">): string {
    return periodLabel(insight.from, insight.to, insight.range === "1d");
}

export function insightDay(insight: Pick<Insight, "requestedAt">): string {
    const sameYear = insight.requestedAt.slice(0, 4) === new Date().toISOString().slice(0, 4);
    return (sameYear ? shortDay : longDay).format(new Date(insight.requestedAt));
}

export function insightMove(insight: Pick<Insight, "movePct" | "currency">): string {
    const sign = insight.movePct < 0 ? "−" : "+";
    return `${sign}${Math.abs(insight.movePct).toFixed(1)}% in ${insight.currency}`;
}

export function sourceHost(url: string): string {
    return url.replace(/^[a-z]+:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0] ?? url;
}
