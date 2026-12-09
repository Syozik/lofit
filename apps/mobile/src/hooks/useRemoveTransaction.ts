import { useAddTransaction, useDeleteTransaction } from "@lofit/api";
import type { Transaction } from "@lofit/domain";
import { useToast } from "../components/Toast";

export function useRemoveTransaction() {
    const remove = useDeleteTransaction();
    const restore = useAddTransaction();
    const show = useToast();

    return (transaction: Transaction) => {
        if (transaction.tripId) {
            show("Remove this from its shared expense");
            return;
        }
        remove.mutate(transaction.id);
        show(`Removed ${transaction.name}`, { label: "Undo", run: () => restore.mutate(transaction) });
    };
}
