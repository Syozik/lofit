import { HISTORY_RANGE_LABELS, cents, pointsWithin, rangeWindow, setDisplayCurrency } from "@lofit/domain";
import type { HistoryRange } from "@lofit/domain";
import { lineScale, shortMoney, signedPercent } from "@lofit/view";
import { FlexWidget, SvgWidget, TextWidget } from "react-native-android-widget";
import type { ColorProp, WidgetInfo, WidgetRepresentation } from "react-native-android-widget";
import { fonts, palettes } from "../theme";
import type { Colors, Scheme } from "../theme";
import type { TrendPoint, TrendSnapshot } from "./snapshot";

export const TREND_WIDGET = "Trend";
export const CYCLE_RANGE = "CYCLE_RANGE";
export const DEFAULT_RANGE: HistoryRange = "1m";

const RANGES: readonly HistoryRange[] = ["1w", "1m", "6m", "1y", "max"];
const PAD = 16;
const HEADER = 50;
const MIN_CHART = 24;
const MAX_MARKS = 120;
const WIDE = 220;

type Size = Pick<WidgetInfo, "width" | "height">;

function dayOf(point: TrendPoint): string {
    return point[0].slice(0, 10);
}

function rangesFor(points: readonly TrendPoint[]): HistoryRange[] {
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last) return ["max"];
    return RANGES.filter((range) => range === "max" || (rangeWindow(range, dayOf(last)).from ?? "") > dayOf(first));
}

function activeRange(points: readonly TrendPoint[], range: HistoryRange): HistoryRange {
    return rangesFor(points).includes(range) ? range : "max";
}

export function nextRange(points: readonly TrendPoint[], range: HistoryRange): HistoryRange {
    const ranges = rangesFor(points);
    return ranges[(ranges.indexOf(activeRange(points, range)) + 1) % ranges.length] ?? "max";
}

function thinned(points: readonly TrendPoint[]): readonly TrendPoint[] {
    const step = Math.ceil(points.length / MAX_MARKS);
    const end = points.length - 1;
    return step <= 1 ? points : points.filter((_, index) => (end - index) % step === 0);
}

function chartSvg(points: readonly TrendPoint[], width: number, height: number, stroke: string): string {
    const line = thinned(points).map(([at, value]) => ({ t: Date.parse(at), value }));
    const scale = lineScale(line, [], width - 2, height - 2);
    const path = line
        .map((point, index) => `${index === 0 ? "M" : "L"}${(scale.x(point.t) + 1).toFixed(1)},${(scale.y(point.value) + 1).toFixed(1)}`)
        .join("");
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
        `<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="${stroke}" stop-opacity="0.28"/>` +
        `<stop offset="1" stop-color="${stroke}" stop-opacity="0"/>` +
        `</linearGradient></defs>` +
        `<path d="${path}L${width - 1},${height}L1,${height}Z" fill="url(#fill)"/>` +
        `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
        `</svg>`
    );
}

function Face({ snapshot, range, size, scheme }: { snapshot: TrendSnapshot | null; range: HistoryRange; size: Size; scheme: Scheme }) {
    const tones = palettes[scheme];
    const colors = tones as Record<keyof Colors, ColorProp>;
    const all = snapshot?.points ?? [];
    const active = activeRange(all, range);
    const last = all[all.length - 1];
    const points = last ? pointsWithin(all, (point) => point[0], rangeWindow(active, dayOf(last))) : [];
    const first = points[0];

    const change = first && last ? last[1] - first[1] : 0;
    const pct = first && first[1] !== 0 ? (change / Math.abs(first[1])) * 100 : 0;
    const sign = change < 0 ? "−" : "+";
    const delta =
        size.width >= WIDE ? `${sign}${shortMoney(cents(change))} · ${signedPercent(pct)}` : signedPercent(pct);

    const chartWidth = Math.round(size.width - PAD * 2);
    const chartHeight = Math.round(size.height - PAD * 2 - HEADER);
    const charted = points.length > 1 && chartWidth > 0 && chartHeight >= MIN_CHART;

    return (
        <FlexWidget
            clickAction="OPEN_APP"
            style={{
                width: "match_parent",
                height: "match_parent",
                padding: PAD,
                borderRadius: 24,
                backgroundColor: colors.surface,
                justifyContent: charted ? "space-between" : "center",
            }}
        >
            <FlexWidget style={{ width: "match_parent" }}>
                <FlexWidget style={{ width: "match_parent", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <TextWidget
                        text="INVESTMENTS"
                        style={{ fontFamily: fonts.medium, fontSize: 10, letterSpacing: 0.1, color: colors.muted }}
                    />
                    {last ? (
                        <FlexWidget
                            clickAction={CYCLE_RANGE}
                            accessibilityLabel="Change range"
                            style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: colors.chip }}
                        >
                            <TextWidget
                                text={HISTORY_RANGE_LABELS[active]}
                                style={{ fontFamily: fonts.medium, fontSize: 10, color: colors.quiet }}
                            />
                        </FlexWidget>
                    ) : null}
                </FlexWidget>
                <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "flex-end" }}>
                    <TextWidget
                        text={last ? shortMoney(cents(last[1])) : "Open lofit"}
                        maxLines={1}
                        style={{ fontFamily: fonts.medium, fontSize: last ? 22 : 15, color: last ? colors.text : colors.quiet }}
                    />
                    {points.length > 1 ? (
                        <TextWidget
                            text={`  ${delta}`}
                            maxLines={1}
                            style={{
                                fontFamily: fonts.medium,
                                fontSize: 11,
                                marginBottom: 4,
                                color: change < 0 ? colors.danger : colors.gain,
                            }}
                        />
                    ) : null}
                </FlexWidget>
            </FlexWidget>

            {charted ? (
                <SvgWidget
                    clickAction={CYCLE_RANGE}
                    svg={chartSvg(points, chartWidth, chartHeight, tones.accent)}
                    style={{ width: chartWidth, height: chartHeight }}
                />
            ) : null}
        </FlexWidget>
    );
}

export function trendWidget(snapshot: TrendSnapshot | null, range: HistoryRange, size: Size): WidgetRepresentation {
    if (snapshot) setDisplayCurrency(snapshot.currency);
    return {
        light: <Face snapshot={snapshot} range={range} size={size} scheme="light" />,
        dark: <Face snapshot={snapshot} range={range} size={size} scheme="dark" />,
    };
}
