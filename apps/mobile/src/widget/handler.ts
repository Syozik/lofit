import { fetchPortfolioHistory, fetchSettings } from "@lofit/api";
import type { WidgetTaskHandlerProps } from "react-native-android-widget";
import { restoredMode } from "../mode";
import { restoredPrivacy } from "../privacy";
import { readRange, readSnapshot, readTrend, trendPoints, writeRange, writeTrend } from "./snapshot";
import type { TrendSnapshot } from "./snapshot";
import { spendWidget } from "./SpendWidget";
import { CYCLE_RANGE, DEFAULT_RANGE, nextRange, TREND_WIDGET, trendWidget } from "./TrendWidget";

const FETCH_TIMEOUT_MS = 15_000;

async function refreshed(stored: TrendSnapshot | null): Promise<TrendSnapshot | null> {
    try {
        if ((await restoredMode()) !== "account") return stored;
        const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), FETCH_TIMEOUT_MS));
        const [history, settings] = await Promise.race([Promise.all([fetchPortfolioHistory(), fetchSettings()]), late]);
        const snapshot = { currency: settings.currency, points: trendPoints(history) };
        await writeTrend(snapshot);
        return snapshot;
    } catch {
        return stored;
    }
}

async function trendTask(props: WidgetTaskHandlerProps): Promise<void> {
    await restoredPrivacy();
    let snapshot = await readTrend();
    let range = await readRange(DEFAULT_RANGE);
    if (props.widgetAction === "WIDGET_CLICK") {
        if (props.clickAction !== CYCLE_RANGE) return;
        range = nextRange(snapshot?.points ?? [], range);
        await writeRange(range);
    } else if (props.widgetAction !== "WIDGET_RESIZED") {
        snapshot = await refreshed(snapshot);
    }
    props.renderWidget(trendWidget(snapshot, range, props.widgetInfo));
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
    if (props.widgetAction === "WIDGET_DELETED") return;
    if (props.widgetInfo.widgetName === TREND_WIDGET) return trendTask(props);
    if (props.widgetAction === "WIDGET_CLICK") return;
    props.renderWidget(spendWidget(await readSnapshot()));
}
