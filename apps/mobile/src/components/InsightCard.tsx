import { INSIGHT_CONFIDENCE_LABELS } from "@lofit/domain";
import type { Insight } from "@lofit/domain";
import { insightMove, insightPeriod, sourceHost } from "@lofit/view";
import * as WebBrowser from "expo-web-browser";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, space, useStyles } from "../theme";
import { makeText } from "./Screen";

export function InsightCard({ insight, bare = false }: { insight: Insight; bare?: boolean }) {
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);

    return (
        <View style={[styles.card, bare && styles.bare]}>
            <View style={[styles.head, bare && styles.wrap]}>
                <Text style={styles.symbol}>{insight.symbol}</Text>
                <Text style={styles.name} numberOfLines={1}>
                    {insight.name}
                </Text>
                <Text style={[styles.move, insight.movePct >= 0 && styles.up]}>{insightMove(insight)}</Text>
            </View>
            <Text style={styles.period}>{insightPeriod(insight)}</Text>

            {insight.status === "pending" && (
                <Text style={styles.wait}>Searching the news. This takes up to a minute.</Text>
            )}

            {insight.status === "failed" && (
                <Text style={styles.wait}>Could not explain this move. Ask again to retry.</Text>
            )}

            {insight.status === "done" && (
                <>
                    <Text style={styles.summary}>{insight.summary}</Text>

                    {insight.drivers.map((driver) => (
                        <View key={driver.title} style={styles.driver}>
                            <Text style={styles.driverTitle}>{driver.title}</Text>
                            <Text style={styles.detail}>{driver.detail}</Text>
                            {driver.sources.map((source) => (
                                <Pressable
                                    key={source.url}
                                    accessibilityRole="link"
                                    hitSlop={6}
                                    onPress={() => void WebBrowser.openBrowserAsync(source.url)}
                                >
                                    <Text style={styles.source} numberOfLines={1}>
                                        {source.title || sourceHost(source.url)}
                                        <Text style={styles.host}>{`  ${sourceHost(source.url)}`}</Text>
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                    ))}

                    {insight.outlook && (
                        <View style={styles.outlook}>
                            <Text style={text.kicker}>What could matter next</Text>
                            <Text style={styles.detail}>{insight.outlook}</Text>
                        </View>
                    )}

                    {insight.confidence && (
                        <Text style={styles.period}>{INSIGHT_CONFIDENCE_LABELS[insight.confidence]}</Text>
                    )}
                </>
            )}
        </View>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        bare: { paddingTop: 0, borderTopWidth: 0 },
        wrap: { flexWrap: "wrap" },
        card: {
            gap: space[3],
            paddingTop: space[6],
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.divider,
        },
        head: { flexDirection: "row", alignItems: "baseline", gap: 8 },
        symbol: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
        name: { flex: 1, fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
        move: {
            fontFamily: fonts.regular,
            fontSize: 12,
            color: colors.quiet,
            fontVariant: ["tabular-nums"],
        },
        up: { color: colors.accentStrong },
        period: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted },
        wait: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted },
        summary: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: colors.text },
        driver: {
            gap: 3,
            paddingLeft: 12,
            borderLeftWidth: 2,
            borderLeftColor: colors.divider,
        },
        driverTitle: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
        detail: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 19, color: colors.quiet },
        source: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.accent },
        host: { color: colors.muted },
        outlook: { gap: 4 },
    });
