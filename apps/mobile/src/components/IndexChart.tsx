import { linePath, lineScale, nearest, percentTick, signedPercent, timeFormats, timeTicks, valueTicks } from "@lofit/view";
import type { ChartSeries, LinePoint } from "@lofit/view";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Line, Path } from "react-native-svg";
import type { Colors } from "../theme";
import { fonts, radius, useStyles, useTheme } from "../theme";

const HEIGHT = 160;
const TIP_WIDTH = 148;

type Props = {
    label: string;
    points: readonly LinePoint[];
    series?: readonly ChartSeries[];
    guide?: { name: string; points: readonly LinePoint[] } | undefined;
    zero: number;
};

export function IndexChart({ label, points, series = [], guide, zero }: Props) {
    const { colors, seriesColor } = useTheme();
    const styles = useStyles(makeStyles);
    const [width, setWidth] = useState(0);
    const [hover, setHover] = useState<number | null>(null);

    const others = [...series, ...(guide ? [guide] : [])].flatMap((line) => line.points.map((point) => point.value));
    const scale = lineScale(points, [...others, zero], width, HEIGHT);
    const { x, y, at, bottom, top, duration } = scale;
    const line = linePath(points, scale);

    const { ticks, step } = valueTicks(bottom, top);
    const formatTick = percentTick(step);
    const time = timeFormats(duration);
    const times = timeTicks(scale);

    const focus = hover === null ? undefined : points[hover];
    const rows =
        hover === null || !focus
            ? []
            : [
                  { name: label, color: colors.accent, value: focus.value },
                  ...(guide?.points[hover]
                      ? [{ name: guide.name, color: colors.subtle, value: guide.points[hover].value }]
                      : []),
                  ...series.flatMap((entry) => {
                      const point = entry.points.find((other) => other.t === focus.t);
                      return point ? [{ name: entry.symbol, color: seriesColor(entry.slot), value: point.value }] : [];
                  }),
              ];

    const track = (pointerX: number) => {
        if (width === 0) return;
        const fraction = Math.min(Math.max(pointerX / width, 0), 1);
        setHover(nearest(points, at(fraction)));
    };

    const scrub = Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-4, 4])
        .failOffsetY([-10, 10])
        .onStart((event) => track(event.x))
        .onUpdate((event) => track(event.x))
        .onFinalize(() => setHover(null));
    const tap = Gesture.Tap()
        .runOnJS(true)
        .onEnd((event) => track(event.x));

    const focusX = focus ? x(focus.t) : 0;

    return (
        <View>
            <GestureDetector gesture={Gesture.Exclusive(scrub, tap)}>
                <View
                    style={styles.plot}
                    onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
                >
                    {width > 0 && (
                        <Svg width={width} height={HEIGHT}>
                            {ticks.map((tick) => (
                                <Line
                                    key={tick}
                                    x1={0}
                                    x2={width}
                                    y1={y(tick)}
                                    y2={y(tick)}
                                    stroke={colors.hairline}
                                    strokeWidth={1}
                                />
                            ))}
                            <Line x1={0} x2={width} y1={y(zero)} y2={y(zero)} stroke={colors.subtle} strokeWidth={1} />
                            {guide && (
                                <Path
                                    d={linePath(guide.points, scale)}
                                    fill="none"
                                    stroke={colors.subtle}
                                    strokeWidth={1.25}
                                    strokeDasharray="4 3"
                                />
                            )}
                            {series.map((entry) => (
                                <Path
                                    key={entry.symbol}
                                    d={linePath(entry.points, scale)}
                                    fill="none"
                                    stroke={seriesColor(entry.slot)}
                                    strokeWidth={1.5}
                                    strokeLinejoin="round"
                                />
                            ))}
                            <Path d={line} fill="none" stroke={colors.accent} strokeWidth={2} strokeLinejoin="round" />
                            {focus && (
                                <Line x1={focusX} x2={focusX} y1={0} y2={HEIGHT} stroke={colors.subtle} strokeWidth={1} />
                            )}
                        </Svg>
                    )}

                    {width > 0 &&
                        ticks.map((tick) => (
                            <Text key={tick} style={[styles.tick, { top: y(tick) - 7 }]} pointerEvents="none">
                                {formatTick(tick - zero)}
                            </Text>
                        ))}

                    {focus &&
                        rows.map((row) => (
                            <View
                                key={row.name}
                                pointerEvents="none"
                                style={[
                                    styles.dot,
                                    { left: focusX - 4.5, top: y(row.value) - 4.5, backgroundColor: row.color },
                                ]}
                            />
                        ))}

                    {focus && (
                        <View
                            pointerEvents="none"
                            style={[
                                styles.tip,
                                { left: Math.min(Math.max(focusX - TIP_WIDTH / 2, 0), Math.max(width - TIP_WIDTH, 0)) },
                            ]}
                        >
                            <Text style={styles.tipTime}>{time.full(focus.t)}</Text>
                            {rows.map((row) => (
                                <View key={row.name} style={styles.tipRow}>
                                    <View style={[styles.key, { backgroundColor: row.color }]} />
                                    <Text style={styles.tipName} numberOfLines={1}>
                                        {row.name}
                                    </Text>
                                    <Text style={styles.tipValue}>{signedPercent(row.value - zero)}</Text>
                                </View>
                            ))}
                        </View>
                    )}
                </View>
            </GestureDetector>

            <View style={styles.axis}>
                {width > 0 &&
                    times.map((tick, index) => (
                        <Text
                            key={tick.t}
                            style={[
                                styles.axisText,
                                index === 0
                                    ? { left: 0 }
                                    : index === times.length - 1
                                      ? { right: 0 }
                                      : { left: tick.fraction * width - 40, width: 80, textAlign: "center" },
                            ]}
                        >
                            {tick.label}
                        </Text>
                    ))}
            </View>
        </View>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        plot: { height: HEIGHT },
        tick: {
            position: "absolute",
            left: 0,
            paddingHorizontal: 3,
            borderRadius: 3,
            backgroundColor: colors.veil,
            fontFamily: fonts.regular,
            fontSize: 10,
            color: colors.muted,
            fontVariant: ["tabular-nums"],
        },
        dot: {
            position: "absolute",
            width: 9,
            height: 9,
            borderRadius: 4.5,
            borderWidth: 2,
            borderColor: colors.surface,
        },
        tip: {
            position: "absolute",
            top: 2,
            width: TIP_WIDTH,
            gap: 1,
            paddingVertical: 4,
            paddingHorizontal: 8,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
        },
        tipTime: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.muted },
        tipRow: { flexDirection: "row", alignItems: "center", gap: 6 },
        key: { width: 12, height: 2, borderRadius: 1 },
        tipName: { flex: 1, fontFamily: fonts.regular, fontSize: 11, color: colors.quiet },
        tipValue: {
            fontFamily: fonts.medium,
            fontSize: 11.5,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
        axis: { height: 16, marginTop: 4 },
        axisText: {
            position: "absolute",
            top: 0,
            fontFamily: fonts.regular,
            fontSize: 10.5,
            color: colors.muted,
            fontVariant: ["tabular-nums"],
        },
    });
