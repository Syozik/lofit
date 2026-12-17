import type { AnalysisRange, DayWindow, Insight, PortfolioAnalysis } from "@lofit/domain";
import { api, apiError, fromJson } from "./client";

export type AnalysisRequest = { range: AnalysisRange; custom: DayWindow };

function windowOf({ range, custom }: AnalysisRequest) {
    return range === "custom" ? { range, from: custom.from, to: custom.to } : { range };
}

export async function fetchPortfolioAnalysis(request: AnalysisRequest): Promise<PortfolioAnalysis> {
    const response = await api().portfolio.analysis.$get({ query: windowOf(request) });
    if (!response.ok) throw await apiError(response);
    return fromJson(await response.json());
}

export async function fetchInsights(): Promise<Insight[]> {
    const response = await api().insights.$get();
    if (!response.ok) throw await apiError(response);
    return fromJson(await response.json());
}

export async function requestInsights(symbols: readonly string[], request: AnalysisRequest): Promise<Insight[]> {
    const response = await api().insights.$post({ json: { ...windowOf(request), symbols: [...symbols] } });
    if (!response.ok) throw await apiError(response);
    return fromJson(await response.json());
}
