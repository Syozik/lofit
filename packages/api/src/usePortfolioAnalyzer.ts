import {
    ANALYSIS_RANGES,
    analysisBounds,
    defaultCustom,
    insightsPending,
    MAX_INSIGHT_SYMBOLS,
    moversSinceBought,
    orderMovers,
} from "@lofit/domain";
import type { AnalysisRange, DayWindow, Insight, MoverBasis, MoverOrder } from "@lofit/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchInsights, fetchPortfolioAnalysis, requestInsights } from "./analysis";
import type { AnalysisRequest } from "./analysis";
import { ApiError } from "./client";
import { useHoldings } from "./useHoldings";

const POLL_MS = 2500;

export function useInsights() {
    return useQuery({
        queryKey: ["insights"],
        queryFn: fetchInsights,
        refetchInterval: (query) => (insightsPending(query.state.data ?? []) ? POLL_MS : false),
    });
}

function useExplainMoves() {
    const client = useQueryClient();

    return useMutation<Insight[], Error, { symbols: readonly string[]; request: AnalysisRequest }>({
        mutationFn: ({ symbols, request }) => requestInsights(symbols, request),
        onSuccess: (asked) => {
            const fresh = new Set(asked.map((insight) => insight.symbol));
            client.setQueryData<Insight[]>(["insights"], (known = []) => [
                ...known.filter((insight) => !fresh.has(insight.symbol)),
                ...asked,
            ]);
        },
    });
}

function messageOf(error: Error | null): string | undefined {
    if (!error) return undefined;
    return error instanceof ApiError ? error.message.replace(/^API \d+: /, "") : "Could not reach the server";
}

export type AnalyzerSelection = {
    range: AnalysisRange;
    custom: DayWindow | null;
    order: MoverOrder;
    basis: MoverBasis;
    slots: readonly (string | null)[];
};

export const INITIAL_ANALYZER: AnalyzerSelection = { range: "1w", custom: null, order: "pct", basis: "period", slots: [] };

type SelectionState = readonly [
    AnalyzerSelection,
    (update: (current: AnalyzerSelection) => AnalyzerSelection) => void,
];

export function usePortfolioAnalyzer([{ range, custom: chosenWindow, order, basis, slots: kept }, select]: SelectionState) {
    const today = new Date().toISOString().slice(0, 10);
    const bounds = analysisBounds(today);
    const custom = chosenWindow ?? defaultCustom(bounds.from, today);

    const request: AnalysisRequest = { range, custom };
    const analysis = useQuery({
        queryKey: ["portfolio", "analysis", range, range === "custom" ? custom : null],
        queryFn: () => fetchPortfolioAnalysis(request),
        staleTime: 5 * 60 * 1000,
        placeholderData: keepPreviousData,
    });
    const insights = useInsights();
    const explain = useExplainMoves();

    const holdings = useHoldings();
    const movers = orderMovers(analysis.data?.movers ?? [], order);
    const rows = basis === "bought" ? orderMovers(moversSinceBought(movers, holdings.data ?? []), order) : movers;
    const priced = new Set(movers.filter((mover) => mover.pct !== null).map((mover) => mover.symbol));
    const held = new Set(movers.map((mover) => mover.symbol));
    const slots = Array.from({ length: MAX_INSIGHT_SYMBOLS }, (_, slot) => {
        const symbol = kept[slot];
        return symbol && priced.has(symbol) ? symbol : null;
    });
    const chosen = slots.filter((symbol): symbol is string => symbol !== null);
    const explained = (insights.data ?? [])
        .filter((insight) => (chosen.length > 0 ? chosen.includes(insight.symbol) : held.has(insight.symbol)))
        .sort((one, other) => (one.requestedAt < other.requestedAt ? 1 : -1));

    return {
        ranges: ANALYSIS_RANGES,
        range,
        selectRange: (next: AnalysisRange) => select((current) => ({ ...current, range: next })),
        custom,
        setCustom: (next: DayWindow) => select((current) => ({ ...current, custom: next })),
        bounds,
        order,
        setOrder: (next: MoverOrder) => select((current) => ({ ...current, order: next })),
        basis,
        setBasis: (next: MoverBasis) => select((current) => ({ ...current, basis: next })),
        analysis: analysis.data,
        movers,
        rows,
        pending: analysis.isPending,
        failed: analysis.isError,
        updating: analysis.isPlaceholderData,
        slots,
        picked: chosen,
        full: chosen.length >= MAX_INSIGHT_SYMBOLS,
        toggle: (symbol: string) => {
            const taken = slots.indexOf(symbol);
            const free = taken < 0 ? slots.indexOf(null) : -1;
            if (taken < 0 && free < 0) return;
            select((current) => ({
                ...current,
                slots: slots.map((other, slot) => (slot === taken ? null : slot === free ? symbol : other)),
            }));
        },
        insights: explained,
        working: explain.isPending || insightsPending(insights.data ?? []),
        explain: () => explain.mutate({ symbols: chosen, request }),
        explainError: messageOf(explain.error),
    };
}

export type PortfolioAnalyzerState = ReturnType<typeof usePortfolioAnalyzer>;
