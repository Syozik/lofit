import { flowNote, flowPeak, monthName, shortMoney } from "@lofit/view";
import type { MonthFlow } from "@lofit/view";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, useStyles, useTheme } from "../theme";
import { makeText } from "./Screen";

const HEIGHT = 72;

type Props = {
    flows: readonly MonthFlow[];
    period: string;
    matching: boolean;
    onPick: (period: string) => void;
};

function barHeight(value: number, peak: number): number {
    return value > 0 ? Math.max(2, Math.round((value / peak) * HEIGHT)) : 0;
}

export function CashFlow({ flows, period, matching, onPick }: Props) {
    const { tokenColor } = useTheme();
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const peak = flowPeak(flows);
    const chosen = flows.find((flow) => flow.period === period);
    const spent = tokenColor("accent-400");
    const income = tokenColor("accent-600");
    const hasIncome = flows.some((flow) => flow.income > 0);
    const note = flowNote(flows, period);

    return (
        <View style={styles.wrap}>
            <View style={styles.head}>
                <Text style={text.kicker}>{matching ? "Matching, by month" : "By month"}</Text>
                <View style={styles.legend}>
                    <View style={[styles.swatch, { backgroundColor: spent }]} />
                    <Text style={styles.legendText}>Spent</Text>
                    {hasIncome && (
                        <>
                            <View style={[styles.swatch, styles.swatchNext, { backgroundColor: income }]} />
                            <Text style={styles.legendText}>Income</Text>
                        </>
                    )}
                </View>
            </View>
            <View style={styles.plot}>
                {flows.map((flow) => {
                    const on = flow.period === period;
                    return (
                        <Pressable
                            key={flow.period}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            accessibilityLabel={`${monthName(flow.period, "long")}: spent ${shortMoney(flow.spent)}, income ${shortMoney(flow.income)}`}
                            onPress={() => onPick(flow.period)}
                            style={styles.column}
                        >
                            <View style={styles.bars}>
                                <View style={[styles.bar, { height: barHeight(flow.spent, peak), backgroundColor: spent }]} />
                                {hasIncome && (
                                    <View style={[styles.bar, { height: barHeight(flow.income, peak), backgroundColor: income }]} />
                                )}
                            </View>
                            <Text style={[styles.month, on && styles.monthOn]}>{monthName(flow.period, "short")}</Text>
                            <View style={[styles.mark, on && styles.markOn]} />
                        </Pressable>
                    );
                })}
            </View>
            {chosen && (
                <Text style={styles.note}>
                    {shortMoney(chosen.spent)} spent
                    {hasIncome ? ` · ${shortMoney(chosen.income)} income` : ""}
                    {note ? ` · ${note}` : ""}
                </Text>
            )}
        </View>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        wrap: { gap: 10 },
        head: { flexDirection: "row", alignItems: "center" },
        legend: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 5 },
        swatch: { width: 8, height: 8, borderRadius: 2 },
        swatchNext: { marginLeft: 8 },
        legendText: { fontFamily: fonts.regular, fontSize: 11, color: colors.quiet },
        plot: {
            flexDirection: "row",
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.divider,
        },
        column: { flex: 1, alignItems: "center", gap: 5, paddingBottom: 4 },
        bars: { height: HEIGHT, flexDirection: "row", alignItems: "flex-end", gap: 2 },
        bar: { width: 10, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
        month: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted },
        monthOn: { fontFamily: fonts.medium, color: colors.text },
        mark: { height: 2, width: 18, borderRadius: 1 },
        markOn: { backgroundColor: colors.accent },
        note: { fontFamily: fonts.regular, fontSize: 12, color: colors.quiet, fontVariant: ["tabular-nums"] },
    });
