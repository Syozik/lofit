import { newId, useImportTransactions } from "@lofit/api";
import { formatMoney, isCurrency, MAX_IMPORT_ENTRIES, parseStatement, tagsFor } from "@lofit/domain";
import type { Account, StatementRow, Tag, Transaction } from "@lofit/domain";
import { dayFormat, MOVE, sameChoice, statementEntry, statementLines } from "@lofit/view";
import { useEffect, useMemo, useState } from "react";

type Props = {
    file: File;
    accounts: readonly Account[];
    history: readonly Transaction[];
    tags: readonly Tag[];
    account: string;
    onBack: () => void;
    onSaved: (message: string) => void;
};

type Read = { rows: StatementRow[]; dropped: number } | { failed: string } | null;

export function StatementImport({ file, accounts, history, tags, account, onBack, onSaved }: Props) {
    const save = useImportTransactions();
    const [read, setRead] = useState<Read>(null);
    const [accountId, setAccountId] = useState(account);
    const [keepBalances, setKeepBalances] = useState(true);
    const [off, setOff] = useState<ReadonlySet<number> | null>(null);
    const [choices, setChoices] = useState<Readonly<Record<number, string>>>({});
    const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());

    useEffect(() => {
        let live = true;
        file.text().then(
            (text) => {
                if (!live) return;
                const rows = parseStatement(text);
                setRead({ rows: rows.slice(0, MAX_IMPORT_ENTRIES), dropped: Math.max(0, rows.length - MAX_IMPORT_ENTRIES) });
            },
            () => {
                if (live) setRead({ failed: "Couldn't read that file" });
            },
        );
        return () => {
            live = false;
        };
    }, [file]);

    const lines = useMemo(() => (read && "rows" in read ? statementLines(read.rows, history) : []), [read, history]);
    const logged = useMemo(() => new Set(lines.flatMap((line, index) => (line.logged ? [index] : []))), [lines]);
    const skipped = off ?? logged;
    const target = accounts.find((one) => one.id === accountId) ?? accounts[0];
    const others = accounts.filter((one) => one.id !== target?.id && one.currency === target?.currency);
    const spending = tagsFor(tags, "expense");
    const earning = tagsFor(tags, "income");
    const picked = lines.length - skipped.size;
    const choiceOf = (index: number) => {
        const choice = choices[index] ?? lines[index]?.guess ?? "";
        return choice.startsWith(MOVE) && !others.some((one) => MOVE + one.id === choice) ? "" : choice;
    };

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

    if (!read) {
        return (
            <div className="import-status" role="status">
                <span className="import-spinner" aria-hidden />
                <span className="import-status-title">Reading statement…</span>
            </div>
        );
    }

    if ("failed" in read || lines.length === 0) {
        return (
            <>
                <div className="sheet-head">
                    <h4 className="sheet-title">From statement</h4>
                </div>
                <div className="import-status" role="alert">
                    <span className="import-status-title">No entries found</span>
                    <span className="import-status-note">
                        {"failed" in read
                            ? read.failed
                            : "This reads CSV exports with a date and an amount column, and CAMT.053 XML files. For a PDF statement, pick the PDF instead."}
                    </span>
                </div>
                <div className="sheet-actions">
                    <button className="btn btn-secondary" onClick={onBack}>
                        Back
                    </button>
                </div>
            </>
        );
    }

    return (
        <>
            <div className="sheet-head">
                <h4 className="sheet-title">From statement</h4>
                <span className="sheet-note">
                    {lines.length} entries · {dayFormat.format(new Date(lines.at(-1)!.day))} –{" "}
                    {dayFormat.format(new Date(lines[0]!.day))}
                </span>
            </div>
            <div className="sheet-fields">
                <label className="field">
                    <span>Account this statement is for</span>
                    <select className="input" value={target?.id ?? ""} onChange={(event) => setAccountId(event.target.value)}>
                        {accounts.map((one) => (
                            <option key={one.id} value={one.id}>
                                {one.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="statement-keep">
                    <input type="checkbox" checked={keepBalances} onChange={(event) => setKeepBalances(event.target.checked)} />
                    <span>
                        Keep balances as they are
                        <span className="sheet-hint">
                            {keepBalances
                                ? "Your balances already include these entries, so only history and spending change."
                                : "Each entry also moves the account balance, as if you logged it now."}
                        </span>
                    </span>
                </label>
                <div className="statement-bar">
                    <button
                        className="btn btn-ghost trip-inline"
                        onClick={() => setOff(picked === 0 ? new Set() : new Set(lines.map((_, index) => index)))}
                    >
                        {picked === 0 ? "Select all" : "Select none"}
                    </button>
                    {logged.size > 0 && (
                        <span className="sheet-hint">{logged.size} look already logged and start unticked</span>
                    )}
                    {read.dropped > 0 && (
                        <span className="sheet-hint">
                            Only the newest {MAX_IMPORT_ENTRIES} are shown; {read.dropped} older left out
                        </span>
                    )}
                </div>
                <div className="statement-list">
                    {lines.map((line, index) => {
                        const currency = isCurrency(line.currency) ? line.currency : target?.currency;
                        const outgoing = line.amount < 0;
                        return (
                            <div key={index} className={`statement-row ${skipped.has(index) ? "skipped" : ""}`}>
                                <input
                                    type="checkbox"
                                    aria-label={`Import ${line.name}`}
                                    checked={!skipped.has(index)}
                                    onChange={() => toggle(index)}
                                />
                                <span className="recent-text">
                                    <span className="recent-name">{line.name}</span>
                                    <span className="recent-meta">
                                        {dayFormat.format(new Date(line.day))}
                                        {line.logged && " · already logged?"}
                                    </span>
                                </span>
                                <select
                                    className="input statement-tag"
                                    aria-label={`Tag for ${line.name}`}
                                    value={choiceOf(index)}
                                    onChange={(event) => choose(index, event.target.value)}
                                >
                                    <option value="">No tag</option>
                                    {(outgoing ? spending : earning).map((tag) => (
                                        <option key={tag.id} value={tag.id}>
                                            {tag.name}
                                        </option>
                                    ))}
                                    {others.length > 0 && (
                                        <optgroup label={outgoing ? "Moved to my account" : "Moved from my account"}>
                                            {others.map((one) => (
                                                <option key={one.id} value={MOVE + one.id}>
                                                    {outgoing ? "→" : "←"} {one.name}
                                                </option>
                                            ))}
                                        </optgroup>
                                    )}
                                </select>
                                <span className={`recent-amount ${outgoing ? "" : "positive"}`}>
                                    {currency ? formatMoney(line.amount, currency) : (line.amount / 100).toFixed(2)}
                                </span>
                            </div>
                        );
                    })}
                </div>
                {save.isError && <span className="gate-error">{save.error.message.replace(/^API \d+: /, "")}</span>}
                <div className="sheet-actions">
                    <button className="btn btn-secondary" onClick={onBack}>
                        Back
                    </button>
                    <button className="btn btn-primary sheet-save" disabled={picked === 0 || !target || save.isPending} onClick={submit}>
                        {save.isPending ? "Adding…" : picked === 0 ? "Nothing selected" : `Add ${picked} ${picked === 1 ? "entry" : "entries"}`}
                    </button>
                </div>
            </div>
        </>
    );
}
