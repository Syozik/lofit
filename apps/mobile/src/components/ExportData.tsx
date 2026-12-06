import { useAccounts, useTags, useTransactions } from "@lofit/api";
import { exportFileName, transactionsCsv } from "@lofit/view";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, space, useStyles } from "../theme";
import { Button } from "./Button";
import { useToast } from "./Toast";

export function ExportData() {
    const styles = useStyles(makeStyles);
    const show = useToast();
    const transactions = useTransactions().data;
    const accounts = useAccounts().data;
    const tags = useTags().data;
    const [busy, setBusy] = useState(false);

    const ready = transactions && accounts && tags;
    const count = transactions?.length ?? 0;

    async function share() {
        if (!ready) return;
        setBusy(true);
        try {
            const csv = transactionsCsv(
                transactions,
                new Map(tags.map((tag) => [tag.id, tag.name])),
                new Map(accounts.map((account) => [account.id, account.name])),
            );
            const file = new File(Paths.cache, exportFileName(new Date().toISOString().slice(0, 10)));
            file.create({ overwrite: true });
            file.write(csv);
            await Sharing.shareAsync(file.uri, { mimeType: "text/csv", dialogTitle: "Export transactions" });
        } catch {
            show("Could not export");
        } finally {
            setBusy(false);
        }
    }

    return (
        <View style={styles.row}>
            <View style={styles.text}>
                <Text style={styles.name}>Export</Text>
                <Text style={styles.hint}>
                    {count === 0 ? "Nothing to export yet." : `${count} ${count === 1 ? "entry" : "entries"} as a CSV file.`}
                </Text>
            </View>
            <Button
                variant="secondary"
                label={busy ? "Exporting…" : "Export"}
                disabled={busy || !ready || count === 0}
                onPress={() => void share()}
            />
        </View>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        row: { flexDirection: "row", alignItems: "center", gap: space[6] },
        text: { flex: 1, gap: 2 },
        name: { fontFamily: fonts.regular, fontSize: 14, color: colors.text },
        hint: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
    });
