import type { NewTransaction } from "@lofit/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { importTransactions } from "./transactions";

const TOUCHED = new Set(["transactions", "accounts", "snapshots", "budgets"]);

export function useImportTransactions() {
    const client = useQueryClient();
    return useMutation<{ added: number }, Error, { entries: readonly NewTransaction[]; keepBalances: boolean }>({
        mutationFn: importTransactions,
        onSuccess: () => client.invalidateQueries({ predicate: (query) => TOUCHED.has(String(query.queryKey[0])) }),
    });
}
