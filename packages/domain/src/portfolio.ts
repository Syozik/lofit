import { holdingGain, holdingValue } from "./holding";
import type { Holding } from "./holding";
import { cents } from "./money";
import type { Cents } from "./money";
import type { Delta } from "./snapshot";
import { ASSET_TYPE_LABELS } from "./types";

export interface Share {
    key: string;
    label: string;
    value: Cents;
    pct: number;
}

export const ALLOCATION_KEYS = ["holding", "type", "currency"] as const;

export type AllocationKey = (typeof ALLOCATION_KEYS)[number];

export const ALLOCATION_LABELS: Record<AllocationKey, string> = {
    holding: "Holding",
    type: "Type",
    currency: "Currency",
};

function labelOf(holding: Holding, key: AllocationKey): string {
    if (key === "type") return ASSET_TYPE_LABELS[holding.type];
    return key === "currency" ? holding.currency : holding.symbol;
}

export function allocationBy(holdings: readonly Holding[], key: AllocationKey, visible = 4): Share[] {
    const byLabel = new Map<string, number>();
    for (const holding of holdings) {
        const label = labelOf(holding, key);
        byLabel.set(label, (byLabel.get(label) ?? 0) + holdingValue(holding));
    }

    const total = [...byLabel.values()].reduce((sum, value) => sum + value, 0);
    const pct = (value: number) => (total === 0 ? 0 : (value / total) * 100);
    const ranked = [...byLabel]
        .map(([label, value]) => ({ key: label, label, value: cents(value), pct: pct(value) }))
        .sort((one, other) => other.value - one.value);

    if (ranked.length <= visible + 1) return ranked;

    const rest = ranked.slice(visible).reduce((sum, share) => sum + share.value, 0);
    return [
        ...ranked.slice(0, visible),
        { key: "other", label: `${ranked.length - visible} more`, value: cents(rest), pct: pct(rest) },
    ];
}

export function allocation(holdings: readonly Holding[], visible = 4): Share[] {
    return allocationBy(holdings, "holding", visible);
}

export interface HoldingGain {
    key: string;
    label: string;
    gain: Delta;
}

export function gainsBySymbol(holdings: readonly Holding[]): HoldingGain[] {
    const bySymbol = new Map<string, { cost: number; value: number }>();
    for (const holding of holdings) {
        if (holding.cost <= 0) continue;
        const entry = bySymbol.get(holding.symbol) ?? { cost: 0, value: 0 };
        entry.cost += holding.cost;
        entry.value += holdingValue(holding);
        bySymbol.set(holding.symbol, entry);
    }

    return [...bySymbol]
        .map(([symbol, entry]) => ({
            key: symbol,
            label: symbol,
            gain: holdingGain({ quantity: 1, price: cents(entry.value), cost: cents(entry.cost) }),
        }))
        .sort((one, other) => other.gain.pct - one.gain.pct);
}

export function portfolioGain(holdings: readonly Holding[]): Delta | undefined {
    const costed = holdings.filter((holding) => holding.cost > 0);
    if (costed.length === 0) return undefined;

    const cost = costed.reduce((sum, holding) => sum + holding.cost, 0);
    const value = costed.reduce((sum, holding) => sum + holdingValue(holding), 0);
    return holdingGain({ quantity: 1, price: cents(value), cost: cents(cost) });
}
