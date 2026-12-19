import { useTrades } from "@lofit/api";
import { allocationBy, formatMoney, gainsBySymbol, portfolioGain } from "@lofit/domain";
import type { AllocationKey, Holding, HoldingGain, Trade } from "@lofit/domain";
import {
    LIST_PAGE,
    dayFormat,
    rankColor,
    signedPercent,
    signedWholeMoney,
    tradeGainLabel,
    tradeNote,
    tradeUnits,
} from "@lofit/view";
import { useRouter } from "expo-router";
import { ArrowRight, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useGuest } from "../mode";
import type { Colors } from "../theme";
import { fonts, radius, space, useStyles, useTheme } from "../theme";
import { Segmented } from "./Choices";
import { ShowMore } from "./ShowMore";

type Mode = "allocation" | "gains" | "buys";

const MODES = [
    { value: "allocation", label: "Allocation" },
    { value: "gains", label: "Gains" },
    { value: "buys", label: "Buys" },
] as const;

export function Allocation({ holdings, by = "holding" }: { holdings: readonly Holding[]; by?: AllocationKey }) {
    const { tokenColor } = useTheme();
    const styles = useStyles(makeStyles);
    const [all, setAll] = useState(false);
    const shares = allocationBy(holdings, by);
    const folded = shares.some((share) => share.key === "other");
    const rows = all && folded ? allocationBy(holdings, by, Infinity) : shares;
    const kept = shares.length - 1;

    return (
        <>
            <View style={styles.strip}>
                {shares.map((share, rank) => (
                    <View
                        key={share.key}
                        style={{
                            flex: share.pct,
                            backgroundColor: tokenColor(rankColor(rank, share.key === "other")),
                        }}
                    />
                ))}
            </View>
            <View style={styles.parts}>
                {rows.map((share, rank) => {
                    const more = share.key === "other";
                    const other = more || (folded && rank >= kept);

                    return (
                        <Pressable
                            key={share.key}
                            style={styles.part}
                            disabled={!more}
                            hitSlop={6}
                            accessibilityRole={more ? "button" : undefined}
                            onPress={() => setAll(true)}
                        >
                            <View style={[styles.dot, { backgroundColor: tokenColor(rankColor(rank, other)) }]} />
                            <Text style={[styles.partName, more && styles.more]} numberOfLines={1}>
                                {share.label}
                            </Text>
                            <Text style={styles.partValue}>{formatMoney(share.value)}</Text>
                            <Text style={styles.partShare}>{Math.round(share.pct)}%</Text>
                        </Pressable>
                    );
                })}
                {all && folded && (
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setAll(false)}>
                        <Text style={[styles.partName, styles.more]}>Show less</Text>
                    </Pressable>
                )}
            </View>
        </>
    );
}

function GainBar({
    row,
    reach,
    diverging,
}: {
    row: HoldingGain;
    reach: number;
    diverging: boolean;
}) {
    const styles = useStyles(makeStyles);
    const length = reach === 0 ? 0 : (Math.abs(row.gain.pct) / reach) * (diverging ? 50 : 100);
    const start = !diverging ? 0 : row.gain.pct < 0 ? 50 - length : 50;
    const up = row.gain.favourable;

    return (
        <View style={styles.gainRow}>
            <Text style={styles.gainName} numberOfLines={1}>
                {row.label}
            </Text>
            <View style={styles.track}>
                {diverging && <View style={styles.axis} />}
                <View
                    style={[
                        styles.fill,
                        up && styles.fillUp,
                        { left: `${start}%`, width: `${Math.max(length, 0.6)}%` },
                    ]}
                />
            </View>
            <Text style={[styles.gainPct, up && styles.up]}>{signedPercent(row.gain.pct)}</Text>
            <Text style={styles.gainAmount}>{signedWholeMoney(row.gain.amount)}</Text>
        </View>
    );
}

function Gains({ holdings }: { holdings: readonly Holding[] }) {
    const styles = useStyles(makeStyles);
    const rows = gainsBySymbol(holdings);
    if (rows.length === 0) return <Text style={styles.empty}>Add what you paid to see gains</Text>;

    const reach = Math.max(...rows.map((row) => Math.abs(row.gain.pct)));
    const diverging = rows.some((row) => row.gain.pct < 0);

    return (
        <View style={styles.parts}>
            {rows.map((row) => (
                <GainBar key={row.key} row={row} reach={reach} diverging={diverging} />
            ))}
        </View>
    );
}

type OpenBuy = (holding: Holding, trade: Trade) => void;

function Buys({ holdings, onOpen }: { holdings: readonly Holding[]; onOpen?: OpenBuy | undefined }) {
    const styles = useStyles(makeStyles);
    const trades = useTrades();
    const [shown, setShown] = useState(LIST_PAGE);
    const held = new Map(holdings.map((holding) => [holding.id, holding]));
    const rows = (trades.data ?? []).flatMap((trade) => {
        const holding = held.get(trade.holdingId);
        return trade.side === "buy" && holding ? [{ trade, holding }] : [];
    });

    if (rows.length === 0) {
        return <Text style={styles.empty}>{trades.isPending ? "Loading buys…" : "No buys recorded yet"}</Text>;
    }

    return (
        <View style={styles.parts}>
            {rows.slice(0, shown).map(({ trade, holding }) => {
                const gain = tradeGainLabel(trade, holding);

                return (
                    <Pressable
                        key={trade.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit buy of ${holding.symbol}`}
                        disabled={!onOpen}
                        onPress={() => onOpen?.(holding, trade)}
                        style={styles.gainRow}
                    >
                        <Text style={styles.gainName} numberOfLines={1}>
                            {holding.symbol}
                        </Text>
                        <View style={styles.buyMain}>
                            <Text style={styles.partValue}>{tradeUnits(trade, holding.type)}</Text>
                            <Text style={styles.gain}>
                                {dayFormat.format(new Date(trade.day))} · {tradeNote(trade)}
                            </Text>
                        </View>
                        <View style={styles.buyFigures}>
                            <Text style={styles.partValue}>{formatMoney(trade.cost)}</Text>
                            <Text style={[styles.gain, gain.favourable && styles.up]}>{gain.text}</Text>
                        </View>
                    </Pressable>
                );
            })}
            <ShowMore shown={shown} total={rows.length} onMore={setShown} />
        </View>
    );
}

type Props = { holdings: readonly Holding[]; onOpenBuy?: OpenBuy | undefined };

export function PortfolioChart({ holdings, onOpenBuy }: Props) {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<Mode>("allocation");
    const gain = portfolioGain(holdings);
    const router = useRouter();
    const guest = useGuest();

    return (
        <View style={styles.card}>
            <View style={styles.top}>
                <Pressable style={styles.row} onPress={() => setOpen(!open)} accessibilityState={{ expanded: open }}>
                    <ChevronRight
                        size={16}
                        color={colors.subtle}
                        style={open && { transform: [{ rotate: "90deg" }] }}
                    />
                    <Text style={styles.name}>Portfolio</Text>
                    {gain && (
                        <Text style={[styles.gain, gain.favourable && styles.up]}>
                            {signedWholeMoney(gain.amount)} · {signedPercent(gain.pct)}
                        </Text>
                    )}
                </Pressable>
                {!guest && (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Analyze portfolio"
                        hitSlop={8}
                        style={styles.go}
                        onPress={() => router.push("/portfolio")}
                    >
                        <ArrowRight size={16} strokeWidth={1.5} color={colors.accent} />
                    </Pressable>
                )}
            </View>

            {open && (
                <View style={styles.body}>
                    <Segmented options={MODES} value={mode} onChange={setMode} />
                    {mode === "allocation" ? (
                        <Allocation holdings={holdings} />
                    ) : mode === "gains" ? (
                        <Gains holdings={holdings} />
                    ) : (
                        <Buys holdings={holdings} onOpen={onOpenBuy} />
                    )}
                </View>
            )}
        </View>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        card: {
            borderRadius: radius.md,
            backgroundColor: colors.surface,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.divider,
        },
        top: { flexDirection: "row", alignItems: "center" },
        go: {
            width: 30,
            height: 30,
            marginRight: 10,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 15,
            backgroundColor: colors.accentTint,
        },
        row: {
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            paddingHorizontal: 14,
        },
        name: { fontFamily: fonts.regular, fontSize: 14, color: colors.text },
        gain: {
            fontFamily: fonts.regular,
            fontSize: 11,
            color: colors.muted,
            fontVariant: ["tabular-nums"],
        },
        up: { color: colors.accentStrong },
        more: { color: colors.accent },
        body: { gap: space[4], paddingHorizontal: 14, paddingBottom: 14 },
        strip: { flexDirection: "row", gap: 2, height: 8, borderRadius: 4, overflow: "hidden" },
        parts: { gap: space[3] },
        part: { flexDirection: "row", alignItems: "center", gap: 10 },
        dot: { width: 6, height: 6, borderRadius: 3 },
        partName: { flex: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.quiet },
        partValue: {
            fontFamily: fonts.regular,
            fontSize: 12.5,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
        partShare: {
            width: 34,
            textAlign: "right",
            fontFamily: fonts.regular,
            fontSize: 11,
            color: colors.muted,
        },
        gainRow: { flexDirection: "row", alignItems: "center", gap: 10 },
        gainName: { width: 52, fontFamily: fonts.regular, fontSize: 12, color: colors.quiet },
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
        gainPct: {
            width: 52,
            textAlign: "right",
            fontFamily: fonts.regular,
            fontSize: 12,
            color: colors.muted,
            fontVariant: ["tabular-nums"],
        },
        gainAmount: {
            width: 64,
            textAlign: "right",
            fontFamily: fonts.regular,
            fontSize: 12,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
        buyMain: { flex: 1, gap: 2 },
        buyFigures: { alignItems: "flex-end", gap: 2 },
        empty: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
    });
