import { useAccounts, useRecurring, useTags, useTransactions } from "@lofit/api";
import { cents, forAccounts } from "@lofit/domain";
import type { Account, Transaction } from "@lofit/domain";
import { dayFormat, historyByMonth, recentEntries, signedAmount, upcomingFor } from "@lofit/view";
import { useState } from "react";
import { monthName, yearOf } from "../period";
import { useToast } from "../toast";
import { useRemoveTransaction } from "../useRemoveTransaction";
import { EntrySheet } from "./entrySheet";
import { Sheet } from "./sheet";
import { TransactionRow } from "./transactionRow";

type ActivityProps = {
    account: Account;
    accounts: readonly Account[];
    onEdit: (transaction: Transaction) => void;
};

export function AccountActivity({ account, accounts, onEdit }: ActivityProps) {
    const transactions = useTransactions();
    const { data: tags } = useTags();
    const remove = useRemoveTransaction();

    if (transactions.isPending) return <span className="recent-empty">Loading…</span>;
    if (transactions.isError) return <span className="recent-empty">Could not load activity</span>;

    const accountNames = new Map(accounts.map((entry) => [entry.id, entry.name]));
    const tagNames = new Map((tags ?? []).map((tag) => [tag.id, tag.name]));
    const months = historyByMonth(
        forAccounts(transactions.data, new Set([account.id])),
        account.id,
    );
    const thisYear = new Date().getUTCFullYear().toString();

    if (months.length === 0) {
        return <span className="recent-empty">No activity on this account yet</span>;
    }

    return months.map((month) => (
        <div key={month.period} className="section recent-section tight">
            <div className="section-head">
                <span className="kicker">
                    {monthName(month.period, "long")}
                    {yearOf(month.period) === thisYear ? "" : ` ${yearOf(month.period)}`}
                </span>
                <span className={`history-net ${month.net > 0 ? "up" : ""}`}>
                    {signedAmount(cents(month.net))}
                </span>
            </div>
            <div className="recent">
                {month.entries.map((transaction) => (
                    <TransactionRow
                        key={transaction.id}
                        transaction={transaction}
                        accountNames={accountNames}
                        tagNames={tagNames}
                        onEdit={onEdit}
                        onDelete={remove}
                        viewedFrom={account.id}
                    />
                ))}
            </div>
        </div>
    ));
}

export function AccountGlance({ account, onHistory }: { account: Account; onHistory: () => void }) {
    const transactions = useTransactions();
    const { data: accounts } = useAccounts();
    const { data: tags } = useTags();
    const { data: recurring } = useRecurring();

    const accountNames = new Map((accounts ?? []).map((entry) => [entry.id, entry.name]));
    const tagNames = new Map((tags ?? []).map((tag) => [tag.id, tag.name]));
    const recent = recentEntries(transactions.data ?? [], account.id);
    const due = upcomingFor(recurring ?? [], account.id);

    return (
        <>
            <div className="glance">
                <div className="glance-head">
                    <span className="kicker">Recent</span>
                    {recent.length > 0 && (
                        <button className="btn btn-ghost glance-all" onClick={onHistory}>
                            See all
                        </button>
                    )}
                </div>
                {recent.length === 0 ? (
                    <span className="recent-empty">
                        {transactions.isPending ? "Loading…" : "No entries on this account yet"}
                    </span>
                ) : (
                    <div className="recent">
                        {recent.map((transaction) => (
                            <TransactionRow
                                key={transaction.id}
                                transaction={transaction}
                                accountNames={accountNames}
                                tagNames={tagNames}
                                viewedFrom={account.id}
                            />
                        ))}
                    </div>
                )}
            </div>

            {due.length > 0 && (
                <div className="glance">
                    <span className="kicker">Coming up</span>
                    {due.map((item) => (
                        <div key={item.id} className="acct-line">
                            <span className="glance-due">{item.name}</span>
                            <span className="acct-line-label">{dayFormat.format(new Date(item.day))}</span>
                            <span className={`acct-line-value ${item.amount < 0 ? "negative" : ""}`}>
                                {signedAmount(cents(item.amount))}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}

type Props = {
    account: Account;
    accounts: readonly Account[];
    onClose: () => void;
};

export function AccountHistory({ account, accounts, onClose }: Props) {
    const transactions = useTransactions();
    const show = useToast();
    const [editing, setEditing] = useState<Transaction | null>(null);
    const count = forAccounts(transactions.data ?? [], new Set([account.id])).length;

    return (
        <>
            <Sheet label={`${account.name} history`} onClose={onClose}>
                <div className="sheet-head">
                    <h4 className="sheet-title">{account.name}</h4>
                    <span className="sheet-note">
                        {count} {count === 1 ? "entry" : "entries"}
                    </span>
                </div>

                <AccountActivity account={account} accounts={accounts} onEdit={setEditing} />
            </Sheet>

            {editing && (
                <EntrySheet entry={editing} onClose={() => setEditing(null)} onSaved={show} />
            )}
        </>
    );
}
