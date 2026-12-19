import { useAccounts, useRecurring, useTags, useTransactions } from "@lofit/api";
import { cents } from "@lofit/domain";
import type { Account } from "@lofit/domain";
import { dayFormat, recentEntries, signedAmount, upcomingFor } from "@lofit/view";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, useStyles, useTheme } from "../theme";
import { makeText } from "./Screen";
import { TransactionRow } from "./TransactionRow";

export function AccountGlance({ account, onHistory }: { account: Account; onHistory: () => void }) {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const text = useStyles(makeText);
    const transactions = useTransactions();
    const accounts = useAccounts();
    const tags = useTags();
    const recurring = useRecurring();

    const accountNames = new Map((accounts.data ?? []).map((entry) => [entry.id, entry.name]));
    const tagNames = new Map((tags.data ?? []).map((tag) => [tag.id, tag.name]));
    const recent = recentEntries(transactions.data ?? [], account.id);
    const due = upcomingFor(recurring.data ?? [], account.id);

    return (
        <>
            <View style={styles.block}>
                <View style={styles.head}>
                    <Text style={text.kicker}>Recent</Text>
                    {recent.length > 0 && (
                        <Pressable accessibilityRole="button" hitSlop={10} onPress={onHistory}>
                            <Text style={styles.all}>See all</Text>
                        </Pressable>
                    )}
                </View>
                {recent.length === 0 ? (
                    <Text style={text.muted}>
                        {transactions.isPending ? "Loading…" : "No entries on this account yet"}
                    </Text>
                ) : (
                    <View>
                        {recent.map((transaction) => (
                            <TransactionRow
                                key={transaction.id}
                                transaction={transaction}
                                accountNames={accountNames}
                                tagNames={tagNames}
                                viewedFrom={account.id}
                                surface={colors.surface}
                            />
                        ))}
                    </View>
                )}
            </View>

            {due.length > 0 && (
                <View style={styles.block}>
                    <Text style={text.kicker}>Coming up</Text>
                    {due.map((item) => (
                        <View key={item.id} style={styles.line}>
                            <Text style={styles.name} numberOfLines={1}>
                                {item.name}
                            </Text>
                            <Text style={styles.day}>{dayFormat.format(new Date(item.day))}</Text>
                            <Text style={styles.amount}>{signedAmount(cents(item.amount))}</Text>
                        </View>
                    ))}
                </View>
            )}
        </>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        block: { gap: 6 },
        head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
        all: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.accent },
        line: { flexDirection: "row", alignItems: "center", gap: 10 },
        name: { flexShrink: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.text },
        day: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.quiet },
        amount: {
            marginLeft: "auto",
            fontFamily: fonts.regular,
            fontSize: 12.5,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
    });
