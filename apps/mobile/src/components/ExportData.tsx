import { useAccounts, useTags, useTransactions } from "@lofit/api";
import { exportFileName, transactionsCsv } from "@lofit/view";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { Button } from "./Button";
import { useToast } from "./Toast";

export function ExportData() {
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
        <Button
            variant="secondary"
            label={busy ? "Exporting…" : "Export"}
            disabled={busy || !ready || count === 0}
            onPress={() => void share()}
        />
    );
}
