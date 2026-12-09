import {
    changePassword,
    deleteUser,
    useDisplayCurrency,
    useRecurring,
    useRecurringBuys,
    useRemoveRecurring,
    useRemoveRecurringBuy,
    useUpdateRecurring,
    useUpdateRecurringBuy,
    useAccounts,
    useConnections,
    useRemoveConnection,
    useTags,
    useTransactions,
    useUpdateSettings,
} from "@lofit/api";
import { cadenceLabel, euros, formatAmount, withSymbol } from "@lofit/domain";
import type { Recurring, RecurringBuy } from "@lofit/domain";
import { dayFormat, exportFileName, parsePositive, transactionsCsv } from "@lofit/view";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ThemePreference } from "../theme";
import { setThemePreference, useThemePreference } from "../theme";
import { CurrencySelect } from "./currencySelect";
import { Sheet } from "./sheet";

const MIN_PASSWORD = 8;

const THEMES: { value: ThemePreference; label: string }[] = [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
];

function ExportData() {
    const transactions = useTransactions().data;
    const accounts = useAccounts().data;
    const tags = useTags().data;
    const count = transactions?.length ?? 0;

    function download() {
        if (!transactions || !accounts || !tags) return;
        const csv = transactionsCsv(
            transactions,
            new Map(tags.map((tag) => [tag.id, tag.name])),
            new Map(accounts.map((account) => [account.id, account.name])),
        );
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = exportFileName(new Date().toISOString().slice(0, 10));
        link.click();
        URL.revokeObjectURL(url);
    }

    return (
        <button
            className="btn btn-secondary"
            disabled={!transactions || !accounts || !tags || count === 0}
            onClick={download}
        >
            Export
        </button>
    );
}

function ChangePassword({ onSaved }: { onSaved: (message: string) => void }) {
    const [open, setOpen] = useState(false);
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const short = next.length > 0 && next.length < MIN_PASSWORD;
    const blocked = pending || !current || next.length < MIN_PASSWORD;

    async function savePassword() {
        if (blocked) return;
        setPending(true);
        setError(null);
        try {
            await changePassword(current, next);
            close();
            onSaved("Password changed");
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : "Something went wrong.");
        } finally {
            setPending(false);
        }
    }

    function close() {
        setOpen(false);
        setCurrent("");
        setNext("");
        setError(null);
    }

    if (!open) {
        return (
            <div className="settings-password settings-row">
                <div className="settings-row-text">
                    <span>Password</span>
                </div>
                <button className="btn btn-secondary" onClick={() => setOpen(true)}>
                    Change
                </button>
            </div>
        );
    }

    return (
        <form
            className="sheet-fields settings-password"
            onSubmit={(event) => {
                event.preventDefault();
                void savePassword();
            }}
        >
            <label className="field">
                <span>Current password</span>
                <input
                    className="input"
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    value={current}
                    onChange={(event) => setCurrent(event.target.value)}
                />
            </label>
            <label className="field">
                <span>New password</span>
                <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={next}
                    onChange={(event) => setNext(event.target.value)}
                />
                {short && <span className="gate-hint">At least {MIN_PASSWORD} characters.</span>}
            </label>
            {error && <span className="gate-error">{error}</span>}
            <div className="settings-delete-actions">
                <button className="btn btn-secondary" type="button" onClick={close}>
                    Cancel
                </button>
                <button className="btn btn-primary" type="submit" disabled={blocked}>
                    {pending ? "One moment…" : "Save password"}
                </button>
            </div>
        </form>
    );
}

function RecurringItem({ item }: { item: Recurring }) {
    const update = useUpdateRecurring();
    const remove = useRemoveRecurring();
    const [amount, setAmount] = useState<string | null>(null);
    const typed = amount === null ? undefined : parsePositive(amount);

    function saveAmount() {
        if (!typed) return;
        const signed = item.kind === "income" ? euros(typed) : euros(-typed);
        update.mutate({ id: item.id, patch: { amount: signed } }, { onSuccess: () => setAmount(null) });
    }

    return (
        <div className={`settings-recurring-item ${item.paused ? "paused" : ""}`}>
            <div className="settings-row">
                <div className="settings-row-text">
                    <span className="settings-recurring-name">{item.name}</span>
                    <span className="gate-hint">
                        {cadenceLabel(item)} ·{" "}
                        {item.paused ? "paused" : `next ${dayFormat.format(new Date(`${item.nextDue}T00:00:00Z`))}`}
                    </span>
                </div>
                <span className={`settings-recurring-amount ${item.amount > 0 ? "gain" : ""}`}>
                    {item.amount > 0 ? "+" : "−"}
                    {withSymbol(formatAmount(item.amount), item.currency)}
                </span>
            </div>
            {amount === null ? (
                <div className="settings-recurring-actions">
                    <button className="btn btn-ghost" onClick={() => setAmount((Math.abs(item.amount) / 100).toFixed(2))}>
                        Edit amount
                    </button>
                    <button
                        className="btn btn-ghost"
                        disabled={update.isPending}
                        onClick={() => update.mutate({ id: item.id, patch: { paused: !item.paused } })}
                    >
                        {item.paused ? "Resume" : "Pause"}
                    </button>
                    <button
                        className="btn btn-ghost settings-recurring-delete"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(item.id)}
                    >
                        Delete
                    </button>
                </div>
            ) : (
                <form
                    className="settings-recurring-actions"
                    onSubmit={(event) => {
                        event.preventDefault();
                        saveAmount();
                    }}
                >
                    <input
                        className="input"
                        inputMode="decimal"
                        autoFocus
                        aria-label={`Amount for ${item.name}`}
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                    />
                    <button className="btn btn-secondary" type="button" onClick={() => setAmount(null)}>
                        Cancel
                    </button>
                    <button className="btn btn-primary" type="submit" disabled={!typed || update.isPending}>
                        Save
                    </button>
                </form>
            )}
            {(update.error ?? remove.error) && (
                <span className="gate-error">{(update.error ?? remove.error)?.message}</span>
            )}
        </div>
    );
}

function units(quantity: number): string {
    return `${quantity} ${quantity === 1 ? "unit" : "units"}`;
}

function RecurringBuyItem({ item }: { item: RecurringBuy }) {
    const update = useUpdateRecurringBuy();
    const remove = useRemoveRecurringBuy();
    const [size, setSize] = useState<string | null>(null);
    const typed = size === null ? undefined : parsePositive(size);
    const byAmount = item.amount !== undefined;

    function saveSize() {
        if (!typed) return;
        const patch = byAmount ? { amount: euros(typed) } : { quantity: typed };
        update.mutate({ id: item.id, patch }, { onSuccess: () => setSize(null) });
    }

    return (
        <div className={`settings-recurring-item ${item.paused ? "paused" : ""}`}>
            <div className="settings-row">
                <div className="settings-row-text">
                    <span className="settings-recurring-name">Buy {item.symbol}</span>
                    <span className="gate-hint">
                        {cadenceLabel(item)} ·{" "}
                        {item.paused ? "paused" : `next ${dayFormat.format(new Date(`${item.nextDue}T00:00:00Z`))}`}
                    </span>
                </div>
                <span className="settings-recurring-amount">
                    {byAmount ? withSymbol(formatAmount(item.amount!), item.currency) : units(item.quantity ?? 0)}
                </span>
            </div>
            {size === null ? (
                <div className="settings-recurring-actions">
                    <button
                        className="btn btn-ghost"
                        onClick={() => setSize(byAmount ? (item.amount! / 100).toFixed(2) : String(item.quantity ?? ""))}
                    >
                        {byAmount ? "Edit amount" : "Edit units"}
                    </button>
                    <button
                        className="btn btn-ghost"
                        disabled={update.isPending}
                        onClick={() => update.mutate({ id: item.id, patch: { paused: !item.paused } })}
                    >
                        {item.paused ? "Resume" : "Pause"}
                    </button>
                    <button
                        className="btn btn-ghost settings-recurring-delete"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(item.id)}
                    >
                        Delete
                    </button>
                </div>
            ) : (
                <form
                    className="settings-recurring-actions"
                    onSubmit={(event) => {
                        event.preventDefault();
                        saveSize();
                    }}
                >
                    <input
                        className="input"
                        inputMode="decimal"
                        autoFocus
                        aria-label={`${byAmount ? "Amount" : "Units"} for ${item.symbol}`}
                        value={size}
                        onChange={(event) => setSize(event.target.value)}
                    />
                    <button className="btn btn-secondary" type="button" onClick={() => setSize(null)}>
                        Cancel
                    </button>
                    <button className="btn btn-primary" type="submit" disabled={!typed || update.isPending}>
                        Save
                    </button>
                </form>
            )}
            {(update.error ?? remove.error) && (
                <span className="gate-error">{(update.error ?? remove.error)?.message}</span>
            )}
        </div>
    );
}

function RecurringList() {
    const recurring = useRecurring();
    const items = recurring.data ?? [];
    const buys = useRecurringBuys().data ?? [];
    if (items.length === 0 && buys.length === 0) return null;

    return (
        <div className="settings-password settings-recurring">
            <div className="settings-row-text">
                <span>Recurring</span>
                <span className="gate-hint">
                    These log themselves on their due date.
                </span>
            </div>
            <div className="settings-recurring-card">
                {items.map((item) => (
                    <RecurringItem key={item.id} item={item} />
                ))}
                {buys.map((item) => (
                    <RecurringBuyItem key={item.id} item={item} />
                ))}
            </div>
        </div>
    );
}

function ConnectAi({ onSaved }: { onSaved: (message: string) => void }) {
    const connections = useConnections();
    const remove = useRemoveConnection();
    const url = connections.data?.url;
    const apps = connections.data?.connections ?? [];

    async function copy() {
        if (!url) return;
        await navigator.clipboard.writeText(url);
        onSaved("Address copied");
    }

    return (
        <div className="settings-password settings-recurring">
            <div className="settings-row-text">
                <span>Connect AI</span>
                <span className="gate-hint">
                    Ask Claude, ChatGPT or another AI app about your money. Add this address there as a connector,
                    then sign in to lofit when it asks. Apps can read your data, never change it.
                </span>
            </div>
            <div className="settings-row">
                <input className="input" readOnly aria-label="Connector address" value={url ?? ""} />
                <button className="btn btn-secondary" disabled={!url} onClick={() => void copy()}>
                    Copy
                </button>
            </div>
            {apps.length > 0 && (
                <div className="settings-recurring-card">
                    {apps.map((app) => (
                        <div key={app.id} className="settings-recurring-item settings-connection">
                            <div className="settings-row">
                                <div className="settings-row-text">
                                    <span className="settings-recurring-name">{app.name}</span>
                                    <span className="gate-hint">
                                        Connected {dayFormat.format(new Date(app.connectedAt))}
                                    </span>
                                </div>
                                <button
                                    className="btn btn-ghost settings-recurring-delete"
                                    disabled={remove.isPending}
                                    onClick={() =>
                                        remove.mutate(app.id, { onSuccess: () => onSaved(`${app.name} disconnected`) })
                                    }
                                >
                                    Remove
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
            {(connections.error ?? remove.error) && (
                <span className="gate-error">{(connections.error ?? remove.error)?.message}</span>
            )}
        </div>
    );
}

function DeleteAccount() {
    const queryClient = useQueryClient();
    const [confirming, setConfirming] = useState(false);
    const [password, setPassword] = useState("");
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function remove() {
        if (pending || !password) return;
        setPending(true);
        setError(null);
        try {
            await deleteUser(password);
            queryClient.clear();
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : "Something went wrong.");
            setPending(false);
        }
    }

    if (!confirming) {
        return (
            <div className="sheet-fields settings-danger">
                <button className="btn btn-secondary settings-delete" onClick={() => setConfirming(true)}>
                    Delete account
                </button>
            </div>
        );
    }

    return (
        <form
            className="sheet-fields settings-danger"
            onSubmit={(event) => {
                event.preventDefault();
                void remove();
            }}
        >
            <p className="sheet-warning">
                This deletes your account and everything in it. It can't be undone.
            </p>
            <label className="field">
                <span>Password</span>
                <input
                    className="input"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                />
            </label>
            {error && <span className="gate-error">{error}</span>}
            <div className="settings-delete-actions">
                <button className="btn btn-secondary" type="button" onClick={() => setConfirming(false)}>
                    Cancel
                </button>
                <button className="btn settings-delete-confirm" type="submit" disabled={pending || !password}>
                    {pending ? "Deleting…" : "Delete forever"}
                </button>
            </div>
        </form>
    );
}

type Props = {
    onClose: () => void;
    onSaved: (message: string) => void;
};

export function SettingsSheet({ onClose, onSaved }: Props) {
    const theme = useThemePreference();
    const currency = useDisplayCurrency();
    const updateSettings = useUpdateSettings();
    return (
        <Sheet label="Settings" onClose={onClose}>
            <div className="sheet-head">
                <h4 className="sheet-title">Settings</h4>
            </div>

            <div className="sheet-fields">
                <div className="field">
                    <span>Theme</span>
                    <div className="seg settings-seg">
                        {THEMES.map((option) => (
                            <label key={option.value} className="seg-opt">
                                <input
                                    type="radio"
                                    name="theme"
                                    checked={theme === option.value}
                                    onChange={() => setThemePreference(option.value)}
                                />
                                {option.label}
                            </label>
                        ))}
                    </div>
                </div>

                <label className="field">
                    <span>Currency</span>
                    <CurrencySelect
                        value={currency}
                        disabled={updateSettings.isPending}
                        onChange={(chosen) =>
                            updateSettings.mutate(
                                { currency: chosen },
                                { onSuccess: () => onSaved(`Showing amounts in ${chosen}`) },
                            )
                        }
                    />
                    <span className="gate-hint">
                        Totals convert to this currency. Each account keeps its own.
                    </span>
                    {updateSettings.error && <span className="gate-error">{updateSettings.error.message}</span>}
                </label>

                <RecurringList />

                <ConnectAi onSaved={onSaved} />

                <ExportData />

                <ChangePassword onSaved={onSaved} />

                <DeleteAccount />
            </div>
        </Sheet>
    );
}
