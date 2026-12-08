import { HISTORY_RANGE_LABELS } from "@lofit/domain";
import type { Currency, HistoryRange, ValuePoint } from "@lofit/domain";
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "lofit-widget";

export type WidgetSnapshot = {
    period: string;
    spent: string;
    budget?: string;
    pct?: number;
    over?: boolean;
    months: number[];
};

export async function readSnapshot(): Promise<WidgetSnapshot | null> {
    try {
        const stored = await AsyncStorage.getItem(KEY);
        const snapshot = stored ? (JSON.parse(stored) as WidgetSnapshot) : null;
        return snapshot && Array.isArray(snapshot.months) ? snapshot : null;
    } catch {
        return null;
    }
}

export async function writeSnapshot(snapshot: WidgetSnapshot | null): Promise<void> {
    if (snapshot) await AsyncStorage.setItem(KEY, JSON.stringify(snapshot));
    else await AsyncStorage.removeItem(KEY);
}

const TREND_KEY = "lofit-widget-trend";
const RANGE_KEY = "lofit-widget-range";

export type TrendPoint = [at: string, value: number];

export type TrendSnapshot = {
    currency: Currency;
    points: TrendPoint[];
};

export function trendPoints(history: readonly ValuePoint[]): TrendPoint[] {
    return history.map((point) => [point.at, point.value]);
}

export async function readTrend(): Promise<TrendSnapshot | null> {
    try {
        const stored = await AsyncStorage.getItem(TREND_KEY);
        const snapshot = stored ? (JSON.parse(stored) as TrendSnapshot) : null;
        return snapshot && Array.isArray(snapshot.points) ? snapshot : null;
    } catch {
        return null;
    }
}

export async function writeTrend(snapshot: TrendSnapshot | null): Promise<void> {
    if (snapshot) await AsyncStorage.setItem(TREND_KEY, JSON.stringify(snapshot));
    else await AsyncStorage.removeItem(TREND_KEY);
}

export async function readRange(fallback: HistoryRange): Promise<HistoryRange> {
    const stored = await AsyncStorage.getItem(RANGE_KEY).catch(() => null);
    return stored && stored in HISTORY_RANGE_LABELS ? (stored as HistoryRange) : fallback;
}

export async function writeRange(range: HistoryRange): Promise<void> {
    await AsyncStorage.setItem(RANGE_KEY, range);
}
