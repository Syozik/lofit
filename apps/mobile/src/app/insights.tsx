import { insightRun, useInsights } from "@lofit/api";
import { pastInsights } from "@lofit/domain";
import { insightDay, LIST_PAGE } from "@lofit/view";
import { useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { InsightCard } from "../components/InsightCard";
import { makeText } from "../components/Screen";
import { ShowMore } from "../components/ShowMore";
import { useTabBarSpace } from "../tabBar";
import type { Colors } from "../theme";
import { fonts, radius, space, useStyles, useTheme } from "../theme";

export default function InsightsScreen() {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const router = useRouter();
    const insights = useInsights();
    const past = pastInsights(insights.data ?? [], insightRun());
    const [picked, setPicked] = useState<string | null>(null);
    const [listed, setListed] = useState(LIST_PAGE);
    const tabBar = useTabBarSpace();
    const shown = past.find((insight) => insight.id === picked) ?? past[0];

    return (
        <SafeAreaView style={styles.screen} edges={["top"]}>
            <Pressable accessibilityRole="button" hitSlop={10} style={styles.back} onPress={() => router.back()}>
                <ChevronLeft size={18} strokeWidth={1.5} color={colors.accent} />
                <Text style={styles.backText}>Portfolio</Text>
            </Pressable>
            <Text style={text.kicker}>Past analyses</Text>
            {shown ? (
                <View style={styles.body}>
                    <ScrollView
                        style={styles.list}
                        contentContainerStyle={[styles.listContent, { paddingBottom: tabBar + 24 }]}
                        showsVerticalScrollIndicator={false}
                    >
                        {past.slice(0, listed).map((insight) => (
                            <Pressable
                                key={insight.id}
                                accessibilityRole="button"
                                accessibilityState={{ selected: insight.id === shown.id }}
                                style={[styles.item, insight.id === shown.id && styles.itemOn]}
                                onPress={() => setPicked(insight.id)}
                            >
                                <Text style={styles.symbol} numberOfLines={1}>
                                    {insight.symbol}
                                </Text>
                                <Text style={styles.day}>{insightDay(insight)}</Text>
                            </Pressable>
                        ))}
                        <ShowMore shown={listed} total={past.length} onMore={setListed} />
                    </ScrollView>
                    <ScrollView
                        key={shown.id}
                        style={styles.detail}
                        contentContainerStyle={[styles.detailContent, { paddingBottom: tabBar + 24 }]}
                    >
                        <InsightCard insight={shown} bare />
                        <Text style={styles.note}>
                            Written by AI from web search results. It can be wrong and is not advice.
                        </Text>
                    </ScrollView>
                </View>
            ) : (
                <Text style={styles.note}>{insights.isPending ? "Loading…" : "No past analyses yet."}</Text>
            )}
        </SafeAreaView>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        back: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start", paddingTop: 14 },
        backText: { fontFamily: fonts.medium, fontSize: 14, color: colors.accent },
        screen: { flex: 1, paddingHorizontal: 20, gap: space[4], backgroundColor: colors.bg },
        body: { flex: 1, flexDirection: "row", gap: space[4] },
        list: { width: 84, flexGrow: 0 },
        listContent: { gap: 2 },
        detailContent: { gap: space[4] },
        item: { gap: 1, paddingVertical: 7, paddingHorizontal: 8, borderRadius: radius.sm },
        itemOn: { backgroundColor: colors.divider },
        symbol: { fontFamily: fonts.semibold, fontSize: 13, color: colors.text },
        day: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.muted, fontVariant: ["tabular-nums"] },
        detail: { flex: 1, minWidth: 0 },
        note: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, color: colors.muted },
    });
