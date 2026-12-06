import { useBudgets, useTags, useTransactions } from "@lofit/api";
import { formatAmount, periodOf, spendByTag, tagsFor, withSymbol } from "@lofit/domain";
import { shortMoney } from "@lofit/view";
import { useEffect } from "react";
import { requestWidgetUpdate } from "react-native-android-widget";
import { writeSnapshot } from "./snapshot";
import type { WidgetSnapshot } from "./snapshot";
import { SPEND_WIDGET, spendWidget } from "./SpendWidget";

async function publish(snapshot: WidgetSnapshot | null): Promise<void> {
    await writeSnapshot(snapshot);
    await requestWidgetUpdate({ widgetName: SPEND_WIDGET, renderWidget: () => spendWidget(snapshot) });
}

export function useWidgetSync(currency: string): void {
    const transactions = useTransactions().data;
    const budgets = useBudgets().data;
    const tags = useTags().data;

    let spent: string | undefined;
    let budget = "";
    if (transactions && budgets && tags) {
        const expense = new Set(tagsFor(tags, "expense").map((tag) => tag.id));
        const summary = spendByTag(
            transactions,
            budgets.filter((one) => expense.has(one.tagId)),
            tags,
            periodOf(new Date().toISOString()),
        );
        spent = withSymbol(formatAmount(summary.spent));
        budget = summary.budgeted > 0 ? shortMoney(summary.budgeted) : "";
    }

    useEffect(() => {
        if (spent === undefined) return;
        const period = periodOf(new Date().toISOString());
        void publish({ period, spent, ...(budget ? { budget } : {}) }).catch(() => undefined);
    }, [spent, budget, currency]);

    useEffect(() => () => void publish(null).catch(() => undefined), []);
}
