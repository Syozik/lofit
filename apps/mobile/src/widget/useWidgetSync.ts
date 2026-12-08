import { fetchPortfolioHistory, useBudgets, useTags, useTransactions } from "@lofit/api";
import { periodOf, spendByTag, tagsFor } from "@lofit/domain";
import type { Currency } from "@lofit/domain";
import { flowWindow, monthlyFlow, shortMoney } from "@lofit/view";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { requestWidgetUpdate } from "react-native-android-widget";
import { useGuest } from "../mode";
import { readRange, trendPoints, writeSnapshot, writeTrend } from "./snapshot";
import type { TrendSnapshot, WidgetSnapshot } from "./snapshot";
import { SPEND_WIDGET, spendWidget } from "./SpendWidget";
import { DEFAULT_RANGE, TREND_WIDGET, trendWidget } from "./TrendWidget";

const HISTORY_STALE_MS = 30 * 60 * 1000;

async function publish(snapshot: WidgetSnapshot | null): Promise<void> {
    await writeSnapshot(snapshot);
    await requestWidgetUpdate({ widgetName: SPEND_WIDGET, renderWidget: () => spendWidget(snapshot) });
}

async function publishTrend(snapshot: TrendSnapshot | null): Promise<void> {
    await writeTrend(snapshot);
    const range = await readRange(DEFAULT_RANGE);
    await requestWidgetUpdate({ widgetName: TREND_WIDGET, renderWidget: (info) => trendWidget(snapshot, range, info) });
}

export function useWidgetSync(currency: Currency, hidden: boolean): void {
    const transactions = useTransactions().data;
    const budgets = useBudgets().data;
    const tags = useTags().data;
    const history = useQuery({
        queryKey: ["portfolio", "all", "daily"],
        queryFn: () => fetchPortfolioHistory(),
        enabled: !useGuest(),
        staleTime: HISTORY_STALE_MS,
    }).data;

    let packed: string | undefined;
    if (transactions && budgets && tags) {
        const period = periodOf(new Date().toISOString());
        const expense = new Set(tagsFor(tags, "expense").map((tag) => tag.id));
        const summary = spendByTag(
            transactions,
            budgets.filter((one) => expense.has(one.tagId)),
            tags,
            period,
        );
        const snapshot: WidgetSnapshot = {
            period,
            spent: shortMoney(summary.spent),
            months: monthlyFlow(transactions, flowWindow(period, period)).map((flow) => flow.spent),
        };
        if (summary.budgeted > 0) {
            snapshot.budget = shortMoney(summary.budgeted);
            snapshot.pct = Math.min(100, Math.round((summary.spent / summary.budgeted) * 100));
            snapshot.over = summary.spent > summary.budgeted;
        }
        packed = JSON.stringify(snapshot);
    }

    const trend = history ? JSON.stringify({ currency, points: trendPoints(history) } satisfies TrendSnapshot) : undefined;

    useEffect(() => {
        if (packed === undefined) return;
        void publish(JSON.parse(packed) as WidgetSnapshot).catch(() => undefined);
    }, [packed, currency]);

    useEffect(() => {
        if (trend === undefined) return;
        void publishTrend(JSON.parse(trend) as TrendSnapshot).catch(() => undefined);
    }, [trend, hidden]);

    useEffect(
        () => () => {
            void publish(null).catch(() => undefined);
            void publishTrend(null).catch(() => undefined);
        },
        [],
    );
}
