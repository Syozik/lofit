import { displayCurrency, isCurrency } from "@lofit/domain";
import type { Account, NewTransaction, StatementRow, Transaction } from "@lofit/domain";
import { tagsFromHistory } from "./tags";

export const MOVE = "account:";

export interface StatementLine extends StatementRow {
    logged: boolean;
    guess: string;
}

export function statementLines(rows: readonly StatementRow[], history: readonly Transaction[]): StatementLine[] {
    const logged = new Map<string, number>();
    for (const transaction of history) {
        const amount = transaction.original?.amount ?? transaction.amount;
        const key = `${transaction.occurredAt.slice(0, 10)}|${Math.abs(amount)}`;
        logged.set(key, (logged.get(key) ?? 0) + 1);
    }

    return rows.map((row) => {
        const key = `${row.day}|${Math.abs(row.amount)}`;
        const left = logged.get(key) ?? 0;
        if (left > 0) logged.set(key, left - 1);
        const guess = tagsFromHistory(history, row.name, row.amount < 0 ? "expense" : "income")?.[0] ?? "";
        return { ...row, logged: left > 0, guess };
    });
}

export function sameChoice(lines: readonly StatementLine[], at: number): number[] {
    const picked = lines[at];
    if (!picked) return [];
    const name = picked.name.toLowerCase();
    return lines.flatMap((line, index) =>
        line.name.toLowerCase() === name && line.amount < 0 === picked.amount < 0 ? [index] : [],
    );
}

export function statementEntry(
    line: StatementRow,
    choice: string,
    account: Pick<Account, "id" | "currency">,
    id: string,
): NewTransaction {
    const currency = isCurrency(line.currency) ? line.currency : account.currency;
    const shared = {
        id,
        name: line.name,
        occurredAt: `${line.day}T12:00:00.000Z`,
        ...(currency === displayCurrency() ? {} : { currency }),
    };

    if (choice.startsWith(MOVE)) {
        const other = choice.slice(MOVE.length);
        const outgoing = line.amount < 0;
        return {
            ...shared,
            kind: "transfer",
            tagIds: [],
            accountId: outgoing ? account.id : other,
            toAccountId: outgoing ? other : account.id,
            amount: (outgoing ? line.amount : -line.amount) as NewTransaction["amount"],
        };
    }

    return {
        ...shared,
        kind: line.amount < 0 ? "expense" : "income",
        tagIds: choice ? [choice] : [],
        accountId: account.id,
        amount: line.amount,
    };
}
