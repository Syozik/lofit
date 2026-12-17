import type { AnalysisRange } from "./analysis";

export const INSIGHT_STATUSES = ["pending", "done", "failed"] as const;

export type InsightStatus = (typeof INSIGHT_STATUSES)[number];

export const INSIGHT_CONFIDENCES = ["high", "medium", "low"] as const;

export type InsightConfidence = (typeof INSIGHT_CONFIDENCES)[number];

export const INSIGHT_CONFIDENCE_LABELS: Record<InsightConfidence, string> = {
    high: "Well explained by the news",
    medium: "Partly explained by the news",
    low: "No clear cause in the news",
};

export const MAX_INSIGHT_SYMBOLS = 6;

export interface InsightSource {
    title: string;
    url: string;
}

export interface InsightDriver {
    title: string;
    detail: string;
    sources: InsightSource[];
}

export interface Insight {
    symbol: string;
    name: string;
    range: AnalysisRange;
    from: string;
    to: string;
    movePct: number;
    currency: string;
    status: InsightStatus;
    summary?: string;
    outlook?: string;
    confidence?: InsightConfidence;
    drivers: InsightDriver[];
    requestedAt: string;
}

export function insightsFor(insights: readonly Insight[], symbols: ReadonlySet<string>): Insight[] {
    return insights.filter((insight) => symbols.has(insight.symbol));
}

export function insightsPending(insights: readonly Insight[]): boolean {
    return insights.some((insight) => insight.status === "pending");
}
