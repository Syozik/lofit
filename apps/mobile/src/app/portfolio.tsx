import { INITIAL_ANALYZER, useHoldings, usePortfolioAnalyzer } from "@lofit/api";
import type { PortfolioAnalyzerState } from "@lofit/api";
import {
    addCents,
    ALLOCATION_KEYS,
    ALLOCATION_LABELS,
    cents,
    currencySymbol,
    formatAmount,
    holdingValue,
    MAX_INSIGHT_SYMBOLS,
    MOVER_BASES,
    MOVER_BASIS_LABELS,
} from "@lofit/domain";
import type { AllocationKey, Holding, Mover, MoverOrder } from "@lofit/domain";
import {
    barFrame,
    barSpan,
    dayFormat,
    moverMeasure,
    performanceChart,
    periodLabel,
    signedAmount,
    signedPercent,
    signedWholeMoney,
} from "@lofit/view";
import type { BarFrame } from "@lofit/view";
import { useRouter } from "expo-router";
import { Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BubbleCloud } from "../components/BubbleCloud";
import { Button } from "../components/Button";
import { Chip, Segmented } from "../components/Choices";
import { Hint } from "../components/Hint";
import { IndexChart } from "../components/IndexChart";
import { InsightCard } from "../components/InsightCard";
import { Allocation } from "../components/PortfolioChart";
import { RangePicker } from "../components/RangePicker";
import { makeText, Screen, Status } from "../components/Screen";
import type { Colors } from "../theme";
import { fonts, radius, space, useStyles, useTheme } from "../theme";

const ORDERS = [
    { value: "pct", label: "Percent" },
    { value: "amount", label: "Amount" },
] as const;

const ALLOCATIONS = ALLOCATION_KEYS.map((value) => ({ value, label: ALLOCATION_LABELS[value] }));

function Waiting({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const styles = useStyles(makeStyles);
    return <Text style={styles.waiting}>{analyzer.failed ? "Could not load prices" : "Loading prices…"}</Text>;
}

function ChartSection({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const { colors, seriesColor } = useTheme();
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const analysis = analyzer.analysis;
    const chart = analysis && performanceChart(analysis, analyzer.slots);

    return (
        <View style={styles.section}>
            <Text style={text.kicker}>Performance</Text>

            {!analysis || !chart ? (
                <Waiting analyzer={analyzer} />
            ) : analysis.days.length < 3 ? (
                <Text style={styles.waiting}>One session is too short to chart</Text>
            ) : (
                <>
                    <IndexChart
                        label="Portfolio"
                        points={chart.portfolio}
                        series={chart.series}
                        guide={chart.benchmark}
                        zero={100}
                    />
                    <View style={styles.legend}>
                        <View style={styles.legendKey}>
                            <View style={[styles.key, { backgroundColor: colors.accent }]} />
                            <Text style={styles.legendText}>Portfolio {signedPercent(analysis.change.pct)}</Text>
                        </View>
                        {analysis.benchmark && (
                            <View style={styles.legendKey}>
                                <View style={styles.dashedKey}>
                                    <View style={styles.dash} />
                                    <View style={styles.dash} />
                                </View>
                                <Text style={styles.legendText}>
                                    {analysis.benchmark.name} {signedPercent(analysis.benchmark.pct)}
                                </Text>
                            </View>
                        )}
                        {chart.series.map((entry) => (
                            <View key={entry.symbol} style={styles.legendKey}>
                                <View style={[styles.key, { backgroundColor: seriesColor(entry.slot) }]} />
                                <Text style={styles.legendText}>{entry.symbol}</Text>
                            </View>
                        ))}
                    </View>
                </>
            )}
        </View>
    );
}

type RowProps = {
    mover: Mover;
    order: MoverOrder;
    frame: BarFrame;
    slot: number;
    note: string;
    disabled: boolean;
    onToggle: (symbol: string) => void;
};

function MoverRow({ mover, order, frame, slot, note, disabled, onToggle }: RowProps) {
    const { colors, seriesColor } = useTheme();
    const styles = useStyles(makeStyles);
    const picked = slot >= 0;
    const measure = moverMeasure(mover, order);
    const span = measure === null ? null : barSpan(measure, frame);

    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: picked, disabled }}
            accessibilityLabel={mover.name}
            disabled={disabled}
            onPress={() => onToggle(mover.symbol)}
            style={[styles.row, disabled && styles.dim]}
        >
            <View style={[styles.box, picked && { backgroundColor: seriesColor(slot), borderColor: seriesColor(slot) }]}>
                {picked && <Check size={12} strokeWidth={3} color={colors.surface} />}
            </View>
            <View style={styles.rowName}>
                <Text style={styles.symbol}>{mover.symbol}</Text>
                <Text style={styles.note} numberOfLines={1}>
                    {note ? `${mover.name} · ${note}` : mover.name}
                </Text>
            </View>
            <View style={styles.track}>
                {frame.diverging && <View style={styles.axis} />}
                {span && (
                    <View
                        style={[
                            styles.fill,
                            (measure ?? 0) >= 0 && styles.fillUp,
                            { left: `${span.start}%`, width: `${Math.max(span.length, 0.6)}%` },
                        ]}
                    />
                )}
            </View>
            <Text style={[styles.pct, (mover.pct ?? -1) >= 0 && styles.up]}>
                {mover.pct === null ? "–" : signedPercent(mover.pct)}
            </Text>
            <Text style={styles.amount}>{mover.pct === null ? "" : signedWholeMoney(mover.amount)}</Text>
        </Pressable>
    );
}

function MoversSection({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const bought = analyzer.basis === "bought";
    const frame = barFrame(analyzer.rows.map((mover) => moverMeasure(mover, analyzer.order)));
    const priced = new Set(analyzer.movers.filter((mover) => mover.pct !== null).map((mover) => mover.symbol));

    return (
        <View style={styles.section}>
            <View style={styles.head}>
                <Text style={text.kicker}>Movers</Text>
                <Segmented options={ORDERS} value={analyzer.order} onChange={analyzer.setOrder} />
            </View>

            <View style={styles.bases}>
                {MOVER_BASES.map((basis) => (
                    <Chip
                        key={basis}
                        label={MOVER_BASIS_LABELS[basis]}
                        selected={analyzer.basis === basis}
                        onPress={() => analyzer.setBasis(basis)}
                    />
                ))}
            </View>

            {analyzer.analysis ? (
                <View>
                    {analyzer.rows.map((mover) => {
                        const slot = analyzer.slots.indexOf(mover.symbol);
                        const note = !priced.has(mover.symbol)
                            ? "No market price"
                            : mover.pct === null
                              ? "No cost recorded"
                              : mover.since
                                ? `since ${dayFormat.format(new Date(mover.since))}`
                                : "";

                        return (
                            <MoverRow
                                key={mover.symbol}
                                mover={mover}
                                order={analyzer.order}
                                frame={frame}
                                slot={slot}
                                note={note}
                                disabled={!priced.has(mover.symbol) || (analyzer.full && slot < 0)}
                                onToggle={analyzer.toggle}
                            />
                        );
                    })}
                </View>
            ) : (
                <Waiting analyzer={analyzer} />
            )}

            {bought && <Text style={styles.note}>Compares what each holding is worth now with what you paid for it.</Text>}
        </View>
    );
}

function WhySection({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const count = analyzer.picked.length;
    const router = useRouter();
    const { colors } = useTheme();

    return (
        <View style={styles.section}>
            <Text style={text.kicker}>Why it moved</Text>

            <Text style={styles.hint}>
                {count > 0
                    ? `${analyzer.picked.join(", ")} over ${analyzer.range === "1d" ? "the last session" : "this period"}`
                    : `Tick up to ${MAX_INSIGHT_SYMBOLS} holdings to get the news behind their moves.`}
            </Text>
            <Button
                label={analyzer.working ? "Reading the news…" : "Explain moves"}
                disabled={count === 0 || analyzer.working}
                onPress={analyzer.explain}
            />

            {analyzer.explainError && <Text style={styles.error}>{analyzer.explainError}</Text>}

            {analyzer.insights.map((insight) => (
                <InsightCard key={insight.id} insight={insight} />
            ))}

            {analyzer.hasPast && (
                <Pressable
                    accessibilityRole="button"
                    hitSlop={10}
                    style={styles.past}
                    onPress={() => router.push("/insights")}
                >
                    <Text style={styles.backText}>Past analyses</Text>
                    <ChevronRight size={18} strokeWidth={1.5} color={colors.accent} />
                </Pressable>
            )}

            <Text style={styles.note}>Written by AI from web search results. It can be wrong and is not advice.</Text>
        </View>
    );
}

function AllocationSection({ holdings, analyzer }: { holdings: readonly Holding[]; analyzer: PortfolioAnalyzerState }) {
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const [by, setBy] = useState<AllocationKey>("holding");

    return (
        <View style={styles.section}>
            <View style={styles.head}>
                <Text style={text.kicker}>Allocation</Text>
                <Segmented options={ALLOCATIONS} value={by} onChange={setBy} />
            </View>
            {by === "holding" && analyzer.analysis ? (
                <>
                    <BubbleCloud analyzer={analyzer} />
                    <Hint
                        id="bubbles"
                        text="Bigger and more solid means you hold more. Blue rose over the period, red fell, grey barely moved. Pinch to zoom in, drag to move around."
                    />
                </>
            ) : (
                <Allocation holdings={holdings} by={by} />
            )}
        </View>
    );
}

function BackHeader() {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const router = useRouter();

    return (
        <Pressable accessibilityRole="button" hitSlop={10} style={styles.back} onPress={() => router.back()}>
            <ChevronLeft size={18} strokeWidth={1.5} color={colors.accent} />
            <Text style={styles.backText}>Accounts</Text>
        </Pressable>
    );
}

export default function PortfolioScreen() {
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const holdings = useHoldings();
    const analyzer = usePortfolioAnalyzer(useState(INITIAL_ANALYZER));

    if (holdings.isPending) {
        return (
            <Screen header={<BackHeader />}>
                <Status text="Loading…" busy />
            </Screen>
        );
    }
    if (holdings.isError) {
        return (
            <Screen header={<BackHeader />}>
                <Status text="Could not load holdings" />
            </Screen>
        );
    }

    const total = holdings.data.reduce((sum, holding) => addCents(sum, holdingValue(holding)), cents(0));
    const analysis = analyzer.analysis;
    const tone = analysis?.change.favourable ? styles.up : null;

    return (
        <Screen header={<BackHeader />}>
            <View style={styles.summary}>
                <Text style={text.kicker}>Portfolio</Text>
                <View style={styles.total}>
                    <Text style={styles.currency}>{currencySymbol()}</Text>
                    <Text style={styles.totalAmount} numberOfLines={1} adjustsFontSizeToFit>
                        {formatAmount(total)}
                    </Text>
                </View>
                {analysis && (
                    <View style={styles.delta}>
                        <Text style={[styles.deltaAmount, tone]}>{signedAmount(analysis.change.amount)}</Text>
                        <Text style={[styles.deltaPct, tone]}>{signedPercent(analysis.change.pct)}</Text>
                        <Text style={styles.deltaVs} numberOfLines={1}>
                            {periodLabel(analysis.from, analysis.to, analyzer.range === "1d")}
                        </Text>
                    </View>
                )}
                <RangePicker
                    ranges={analyzer.ranges}
                    active={analyzer.range}
                    onSelect={analyzer.selectRange}
                    custom={analyzer.custom}
                    onCustom={analyzer.setCustom}
                    bounds={analyzer.bounds}
                />
            </View>

            <View style={[styles.body, analyzer.updating && styles.updating]}>
                <ChartSection analyzer={analyzer} />
                <MoversSection analyzer={analyzer} />
                <WhySection analyzer={analyzer} />
                <AllocationSection holdings={holdings.data} analyzer={analyzer} />
            </View>
        </Screen>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        back: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start", paddingTop: 14 },
        backText: { fontFamily: fonts.medium, fontSize: 14, color: colors.accent },
        past: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start" },
        summary: { gap: 6 },
        total: { flexDirection: "row", alignItems: "center", gap: 8 },
        currency: { fontFamily: fonts.medium, fontSize: 30, color: colors.subtle },
        totalAmount: {
            flexShrink: 1,
            fontFamily: fonts.medium,
            fontSize: 48,
            letterSpacing: -1.6,
            color: colors.text,
            fontVariant: ["tabular-nums", "lining-nums"],
        },
        delta: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2, marginBottom: 6 },
        deltaAmount: {
            fontFamily: fonts.regular,
            fontSize: 13,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
        deltaPct: { fontFamily: fonts.regular, fontSize: 13, color: colors.text, opacity: 0.7 },
        deltaVs: { flexShrink: 1, fontFamily: fonts.regular, fontSize: 13, color: colors.muted },
        up: { color: colors.accentStrong },
        body: { gap: space[8] },
        updating: { opacity: 0.55 },
        section: { gap: space[6] },
        head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
        waiting: {
            paddingVertical: 40,
            textAlign: "center",
            fontFamily: fonts.regular,
            fontSize: 12,
            color: colors.muted,
        },
        legend: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 14, rowGap: 4 },
        legendKey: { flexDirection: "row", alignItems: "center", gap: 6 },
        key: { width: 12, height: 2, borderRadius: 1 },
        dashedKey: { flexDirection: "row", gap: 2 },
        dash: { width: 5, height: 1.5, backgroundColor: colors.subtle },
        bases: { flexDirection: "row", gap: 6 },
        legendText: { fontFamily: fonts.regular, fontSize: 11, color: colors.quiet },
        note: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, color: colors.muted },
        row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 },
        dim: { opacity: 0.45 },
        box: {
            width: 18,
            height: 18,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radius.sm,
            borderWidth: 1.5,
            borderColor: colors.subtle,
        },
        rowName: { flex: 1.1, gap: 1 },
        symbol: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
        track: { flex: 1, height: 10 },
        axis: {
            position: "absolute",
            left: "50%",
            top: -2,
            bottom: -2,
            width: 1,
            backgroundColor: colors.divider,
        },
        fill: {
            position: "absolute",
            top: 0,
            bottom: 0,
            borderRadius: 4,
            backgroundColor: colors.subtle,
        },
        fillUp: { backgroundColor: colors.gain },
        pct: {
            width: 50,
            textAlign: "right",
            fontFamily: fonts.regular,
            fontSize: 12,
            color: colors.muted,
            fontVariant: ["tabular-nums"],
        },
        amount: {
            width: 58,
            textAlign: "right",
            fontFamily: fonts.regular,
            fontSize: 12,
            color: colors.muted,
            fontVariant: ["tabular-nums"],
        },
        hint: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, color: colors.quiet },
        error: { fontFamily: fonts.regular, fontSize: 12, color: colors.danger },
    });
