import { cents, periodOf, shiftPeriod } from "@lofit/domain";
import type { Cents, Transaction } from "@lofit/domain";
import { shortMoney } from "./format";

export type MonthFlow = { period: string; income: Cents; spent: Cents };

export const FLOW_MONTHS = 6;

export function flowWindow(period: string, current: string, months = FLOW_MONTHS): string[] {
    const end = period > shiftPeriod(current, -months) ? current : period;
    return Array.from({ length: months }, (_, index) => shiftPeriod(end, index - months + 1));
}

export function monthlyFlow(transactions: readonly Transaction[], periods: readonly string[]): MonthFlow[] {
    const flows = new Map(periods.map((period) => [period, { period, income: 0, spent: 0 }]));
    for (const transaction of transactions) {
        const flow = flows.get(periodOf(transaction.occurredAt));
        if (!flow) continue;
        if (transaction.kind === "expense") flow.spent += Math.abs(transaction.amount);
        else if (transaction.kind === "income") flow.income += Math.abs(transaction.amount);
    }
    return [...flows.values()].map((flow) => ({
        period: flow.period,
        income: cents(flow.income),
        spent: cents(flow.spent),
    }));
}

export function flowPeak(flows: readonly MonthFlow[]): number {
    return Math.max(1, ...flows.flatMap((flow) => [flow.income, flow.spent]));
}

export function flowNote(flows: readonly MonthFlow[], period: string): string {
    const chosen = flows.find((flow) => flow.period === period);
    const others = flows.filter((flow) => flow.period !== period && flow.spent > 0);
    if (!chosen || others.length === 0) return "";

    const usual = others.reduce((sum, flow) => sum + flow.spent, 0) / others.length;
    const gap = Math.round(((chosen.spent - usual) / usual) * 100);
    const average = `${shortMoney(cents(Math.round(usual)))} average`;
    if (gap === 0) return `In line with the ${average}`;
    return `${Math.abs(gap)}% ${gap > 0 ? "above" : "below"} the ${average}`;
}
