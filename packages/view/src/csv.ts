import { byRecency, displayCurrency, KIND_LABELS } from "@lofit/domain";
import type { Transaction } from "@lofit/domain";

const HEADER = [
    "Date",
    "Type",
    "Description",
    "Amount",
    "Currency",
    "Account",
    "To account",
    "Received",
    "Tags",
    "Original amount",
    "Original currency",
];

function cell(value: string): string {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function money(value: number | undefined): string {
    return value === undefined ? "" : (value / 100).toFixed(2);
}

export function transactionsCsv(
    transactions: readonly Transaction[],
    tagNames: ReadonlyMap<string, string>,
    accountNames: ReadonlyMap<string, string>,
): string {
    const currency = displayCurrency();
    const rows = byRecency(transactions).map((transaction) =>
        [
            transaction.occurredAt.slice(0, 10),
            KIND_LABELS[transaction.kind],
            cell(transaction.name),
            money(transaction.amount),
            currency,
            cell(accountNames.get(transaction.accountId) ?? ""),
            cell(transaction.toAccountId ? (accountNames.get(transaction.toAccountId) ?? "") : ""),
            money(transaction.toAmount),
            cell(transaction.tagIds.map((id) => tagNames.get(id) ?? "").filter(Boolean).join("; ")),
            money(transaction.original?.amount),
            transaction.original?.currency ?? "",
        ].join(","),
    );
    return [HEADER.join(","), ...rows].join("\r\n") + "\r\n";
}

export function exportFileName(today: string): string {
    return `lofit-transactions-${today}.csv`;
}
