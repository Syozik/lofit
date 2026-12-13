import { newId, useImportTransactions } from "@lofit/api";
import { formatMoney, isCurrency, MAX_IMPORT_ENTRIES, parseStatement, tagsFor } from "@lofit/domain";
import type { Account, Tag, Transaction } from "@lofit/domain";
import { dayFormat, MOVE, sameChoice, statementEntry, statementLines } from "@lofit/view";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, space, useStyles } from "../theme";
import { Button } from "./Button";
import { Chip, ChipRow } from "./Choices";
import { Select } from "./Select";
import { SheetActions } from "./Sheet";

type Props = {
    text: string;
    accounts: readonly Account[];
    history: readonly Transaction[];
    tags: readonly Tag[];
    account: string;
    onBack: () => void;
    onSaved: (message: string) => void;
};

export function StatementImport({ text, accounts, history, tags, account, onBack, onSaved }: Props) {
    const styles = useStyles(makeStyles);
    const save = useImportTransactions();
    const [accountId, setAccountId] = useState(account);
    const [keepBalances, setKeepBalances] = useState(true);
    const [off, setOff] = useState<ReadonlySet<number> | null>(null);
    const [choices, setChoices] = useState<Readonly<Record<number, string>>>({});
    const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
    const [open, setOpen] = useState<number | null>(null);

    const parsed = useMemo(() => parseStatement(text), [text]);
    const lines = useMemo(() => statementLines(parsed.slice(0, MAX_IMPORT_ENTRIES), history), [parsed, history]);
    const logged = useMemo(() => new Set(lines.flatMap((line, index) => (line.logged ? [index] : []))), [lines]);
    const skipped = off ?? logged;
    const target = accounts.find((one) => one.id === accountId) ?? accounts[0];
    const others = accounts.filter((one) => one.id !== target?.id && one.currency === target?.currency);
    const spending = tagsFor(tags, "expense");
    const earning = tagsFor(tags, "income");
    const picked = lines.length - skipped.size;
    const dropped = parsed.length - lines.length;

    function choiceOf(index: number): string {
        const choice = choices[index] ?? lines[index]?.guess ?? "";
        return choice.startsWith(MOVE) && !others.some((one) => MOVE + one.id === choice) ? "" : choice;
    }

    function labelOf(choice: string, outgoing: boolean): string {
        if (!choice) return "No tag";
        if (choice.startsWith(MOVE)) {
            const other = others.find((one) => MOVE + one.id === choice);
            return `${outgoing ? "→" : "←"} ${other?.name ?? "Account"}`;
        }
        return tags.find((tag) => tag.id === choice)?.name ?? "No tag";
    }

    function toggle(index: number) {
        const next = new Set(skipped);
        if (!next.delete(index)) next.add(index);
        setOff(next);
    }

    function choose(index: number, choice: string) {
        const next = { ...choices };
        for (const other of sameChoice(lines, index)) {
            if (other === index || !chosen.has(other)) next[other] = choice;
        }
        setChoices(next);
        setChosen(new Set(chosen).add(index));
        setOpen(null);
    }

    function submit() {
        if (!target || picked === 0 || save.isPending) return;
        const entries = lines.flatMap((line, index) =>
            skipped.has(index) ? [] : [statementEntry(line, choiceOf(index), target, newId())],
        );
        save.mutate(
            { entries, keepBalances },
            { onSuccess: ({ added }) => onSaved(`Added ${added} ${added === 1 ? "entry" : "entries"} to ${target.name}`) },
        );
    }

    if (lines.length === 0) {
        return (
            <>
                <View style={styles.status}>
                    <Text style={styles.statusTitle}>No entries found</Text>
                    <Text style={styles.hint}>
                        This reads CSV exports with a date and an amount column, and CAMT.053 XML files.
                    </Text>
                </View>
                <SheetActions>
                    <Button variant="secondary" label="Back" onPress={onBack} style={styles.grow} />
                </SheetActions>
            </>
        );
    }

    return (
        <>
            <Text style={styles.hint}>
                {lines.length} entries · {dayFormat.format(new Date(lines.at(-1)!.day))} –{" "}
                {dayFormat.format(new Date(lines[0]!.day))}
                {dropped > 0 ? ` · ${dropped} older left out` : ""}
            </Text>
            <Select
                label="Account this statement is for"
                value={target?.id ?? ""}
                options={accounts.map((one) => ({ value: one.id, label: one.name }))}
                onChange={setAccountId}
            />
            <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: keepBalances }}
                onPress={() => setKeepBalances(!keepBalances)}
                style={styles.keep}
            >
                <View style={[styles.box, keepBalances && styles.boxOn]}>
                    {keepBalances && <Text style={styles.tick}>✓</Text>}
                </View>
                <View style={styles.rowText}>
                    <Text style={styles.name}>Keep balances as they are</Text>
                    <Text style={styles.hint}>
                        {keepBalances
                            ? "Your balances already include these entries, so only history and spending change."
                            : "Each entry also moves the account balance, as if you logged it now."}
                    </Text>
                </View>
            </Pressable>
            <View style={styles.bar}>
                <Pressable
                    hitSlop={8}
                    onPress={() => setOff(picked === 0 ? new Set() : new Set(lines.map((_, index) => index)))}
                >
                    <Text style={styles.link}>{picked === 0 ? "Select all" : "Select none"}</Text>
                </Pressable>
                {logged.size > 0 && <Text style={styles.hint}>{logged.size} look already logged</Text>}
            </View>
            <View>
                {lines.map((line, index) => {
                    const currency = isCurrency(line.currency) ? line.currency : target?.currency;
                    const outgoing = line.amount < 0;
                    const on = !skipped.has(index);
                    const choice = choiceOf(index);
                    return (
                        <View key={index} style={[styles.row, !on && styles.dim]}>
                            <View style={styles.rowTop}>
                                <Pressable
                                    accessibilityRole="checkbox"
                                    accessibilityLabel={`Import ${line.name}`}
                                    accessibilityState={{ checked: on }}
                                    hitSlop={8}
                                    onPress={() => toggle(index)}
                                    style={[styles.box, on && styles.boxOn]}
                                >
                                    {on && <Text style={styles.tick}>✓</Text>}
                                </Pressable>
                                <Pressable style={styles.rowText} onPress={() => setOpen(open === index ? null : index)}>
                                    <Text style={styles.name} numberOfLines={1}>
                                        {line.name}
                                    </Text>
                                    <Text style={styles.meta} numberOfLines={1}>
                                        {dayFormat.format(new Date(line.day))} · {labelOf(choice, outgoing)}
                                        {line.logged ? " · already logged?" : ""}
                                    </Text>
                                </Pressable>
                                <Text style={[styles.amount, !outgoing && styles.positive]}>
                                    {currency ? formatMoney(line.amount, currency) : (line.amount / 100).toFixed(2)}
                                </Text>
                            </View>
                            {open === index && (
                                <ChipRow>
                                    <Chip label="No tag" selected={choice === ""} onPress={() => choose(index, "")} />
                                    {(outgoing ? spending : earning).map((tag) => (
                                        <Chip
                                            key={tag.id}
                                            label={tag.name}
                                            selected={choice === tag.id}
                                            onPress={() => choose(index, tag.id)}
                                        />
                                    ))}
                                    {others.map((one) => (
                                        <Chip
                                            key={one.id}
                                            label={`${outgoing ? "→" : "←"} ${one.name}`}
                                            selected={choice === MOVE + one.id}
                                            onPress={() => choose(index, MOVE + one.id)}
                                        />
                                    ))}
                                </ChipRow>
                            )}
                        </View>
                    );
                })}
            </View>
            {save.isError && <Text style={styles.error}>{save.error.message.replace(/^API \d+: /, "")}</Text>}
            <SheetActions>
                <Button variant="secondary" label="Back" onPress={onBack} style={styles.grow} />
                <Button
                    label={save.isPending ? "Adding…" : picked === 0 ? "Nothing selected" : `Add ${picked}`}
                    disabled={picked === 0 || !target || save.isPending}
                    onPress={submit}
                    style={styles.grow2}
                />
            </SheetActions>
        </>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        grow: { flex: 1 },
        grow2: { flex: 2 },
        status: { alignItems: "center", gap: 6, paddingVertical: space[6] },
        statusTitle: { fontFamily: fonts.regular, fontSize: 15, color: colors.text },
        hint: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 16, color: colors.muted },
        keep: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
        bar: { flexDirection: "row", alignItems: "center", gap: 14 },
        link: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.accent },
        box: {
            width: 20,
            height: 20,
            borderRadius: 5,
            borderWidth: 1,
            borderColor: colors.divider,
            alignItems: "center",
            justifyContent: "center",
        },
        boxOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentSoft },
        tick: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 14, color: colors.accentInk },
        row: {
            gap: 8,
            paddingVertical: 9,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.divider,
        },
        rowTop: { flexDirection: "row", alignItems: "center", gap: 10 },
        dim: { opacity: 0.5 },
        rowText: { flex: 1, minWidth: 0, gap: 2 },
        name: { fontFamily: fonts.regular, fontSize: 14, color: colors.text },
        meta: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted },
        amount: { fontFamily: fonts.regular, fontSize: 14, color: colors.text, fontVariant: ["tabular-nums"] },
        positive: { color: colors.accent },
        error: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.danger },
    });
