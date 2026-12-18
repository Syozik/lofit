import {
    useAccounts,
    useAddTrip,
    useAddTripMember,
    useAddTripPayment,
    useConfirmTripPayment,
    useDeleteTrip,
    useDeleteTripExpense,
    useDeleteTripPayment,
    useSaveTripExpense,
    useSession,
    useTags,
    useTrips,
    useUpdateTrip,
} from "@lofit/api";
import {
    CURRENCIES,
    currencyLabel,
    currencySymbol,
    displayCurrency,
    euros,
    formatMoney,
    memberSpend,
    settlePlan,
    shareOf,
    tagsFor,
    tripBalances,
    tripTotal,
} from "@lofit/domain";
import type { Cents, Currency, Trip, TripExpense, TripMember, TripTransfer } from "@lofit/domain";
import { dayFormat, parsePositive } from "@lofit/view";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { sharedTripUrl, tripStanding } from "../helpers/trip";
import { useToast } from "../toast";
import { CurrencySelect } from "./currencySelect";
import { Sheet } from "./sheet";

function today(): string {
    return new Date().toISOString().slice(0, 10);
}

function toInstant(day: string): string {
    return `${day}T${new Date().toISOString().slice(11)}`;
}

function nameOf(members: readonly TripMember[], id: string, own = "You"): string {
    const member = members.find((one) => one.id === id);
    return member ? (member.self ? own : member.name) : "Someone";
}

type NewTripProps = {
    onClose: () => void;
    onCreated: (trip: Trip) => void;
};

export function NewTripSheet({ onClose, onCreated }: NewTripProps) {
    const session = useSession();
    const addTrip = useAddTrip();
    const [name, setName] = useState("");
    const [selfName, setSelfName] = useState<string | undefined>(undefined);
    const [people, setPeople] = useState<string[]>([]);
    const [person, setPerson] = useState("");
    const [currency, setCurrency] = useState<Currency>(displayCurrency());

    const own = selfName ?? session.data?.user.name ?? "";
    const everyone = person.trim() ? [...people, person.trim()] : people;
    const blocked = addTrip.isPending || !name.trim() || !own.trim() || everyone.length === 0;

    function addPerson() {
        if (!person.trim()) return;
        setPeople([...people, person.trim()]);
        setPerson("");
    }

    function save() {
        if (blocked) return;
        addTrip.mutate(
            { name: name.trim(), selfName: own.trim(), members: everyone, currency },
            {
                onSuccess: (trip) => {
                    onClose();
                    onCreated(trip);
                },
            },
        );
    }

    return (
        <Sheet label="New shared expense" onClose={onClose}>
            <div className="sheet-head">
                <h4 className="sheet-title">New shared expense</h4>
            </div>
            <div className="sheet-fields">
                <label className="field">
                    <span>Name</span>
                    <input
                        autoComplete="off"
                        className="input"
                        autoFocus
                        placeholder="Lisbon in May"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                    />
                </label>
                <div className="sheet-pair">
                    <label className="field">
                        <span>Your name</span>
                        <input
                            autoComplete="off"
                            className="input"
                            value={own}
                            onChange={(event) => setSelfName(event.target.value)}
                        />
                    </label>
                    <label className="field">
                        <span>Settled in</span>
                        <CurrencySelect value={currency} onChange={setCurrency} />
                    </label>
                </div>
                <div className="field">
                    <span>Who else is coming</span>
                    <div className="sheet-chips">
                        {people.map((one, index) => (
                            <button
                                key={`${one}-${index}`}
                                className="tag sheet-chip selected"
                                title={`Remove ${one}`}
                                onClick={() => setPeople(people.filter((_, at) => at !== index))}
                            >
                                {one} ×
                            </button>
                        ))}
                        <input
                            autoComplete="off"
                            className="input sheet-new-tag"
                            placeholder="Add a name"
                            value={person}
                            onChange={(event) => setPerson(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === ",") {
                                    event.preventDefault();
                                    addPerson();
                                }
                            }}
                            onBlur={addPerson}
                        />
                    </div>
                </div>
                {addTrip.isError && <span className="gate-error">{addTrip.error.message}</span>}
                <div className="sheet-actions">
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn btn-primary sheet-save" disabled={blocked} onClick={save}>
                        {addTrip.isPending ? "Saving…" : "Start"}
                    </button>
                </div>
            </div>
        </Sheet>
    );
}

type ExpenseFormProps = {
    trip: Trip;
    expense?: TripExpense | undefined;
    onDone: () => void;
};

function ExpenseForm({ trip, expense, onDone }: ExpenseFormProps) {
    const accounts = (useAccounts().data ?? []).filter((account) => !account.tripId);
    const tags = tagsFor(useTags().data ?? [], "expense");
    const save = useSaveTripExpense();
    const remove = useDeleteTripExpense();
    const self = trip.members.find((member) => member.self);
    const typed = expense?.original ?? expense;

    const [name, setName] = useState(expense?.name ?? "");
    const [amount, setAmount] = useState(typed ? (typed.amount / 100).toFixed(2) : "");
    const [currency, setCurrency] = useState<Currency>(expense?.original?.currency ?? trip.currency);
    const [paidBy, setPaidBy] = useState(expense?.paidBy ?? self?.id ?? "");
    const [accountId, setAccountId] = useState(expense?.accountId ?? "");
    const [shares, setShares] = useState<readonly string[]>(expense?.shares ?? trip.members.map((member) => member.id));
    const [tagIds, setTagIds] = useState<readonly string[]>(expense?.tagIds ?? []);
    const [day, setDay] = useState(expense?.occurredAt.slice(0, 10) ?? today());

    const value = parsePositive(amount);
    const mine = paidBy === self?.id;
    const account = accountId || accounts[0]?.id || "";
    const pending = save.isPending || remove.isPending;
    const blocked = pending || !name.trim() || value === undefined || shares.length === 0 || (mine && !account);
    const each = value !== undefined && shares.length > 0 ? euros(value / shares.length) : undefined;
    const error = save.error ?? remove.error;

    function toggle(list: readonly string[], id: string): string[] {
        return list.includes(id) ? list.filter((one) => one !== id) : [...list, id];
    }

    function submit() {
        if (blocked || value === undefined) return;
        save.mutate(
            {
                id: trip.id,
                ...(expense ? { expenseId: expense.id } : {}),
                draft: {
                    name: name.trim(),
                    amount: euros(value),
                    ...(currency === trip.currency ? {} : { currency }),
                    paidBy,
                    ...(mine ? { accountId: account } : {}),
                    shares: trip.members.map((member) => member.id).filter((id) => shares.includes(id)),
                    tagIds: [...tagIds],
                    occurredAt: expense && day === expense.occurredAt.slice(0, 10) ? expense.occurredAt : toInstant(day),
                },
            },
            { onSuccess: onDone },
        );
    }

    return (
        <>
            <div className="sheet-head">
                <h4 className="sheet-title">{expense ? "Edit expense" : "Add expense"}</h4>
                <span className="sheet-note">{trip.name}</span>
            </div>
            <div className="sheet-amount">
                <label className="sheet-currency switchable">
                    {currencySymbol(currency)}
                    <select
                        aria-label="Currency"
                        value={currency}
                        onChange={(event) => setCurrency(event.target.value as Currency)}
                    >
                        {CURRENCIES.map((option) => (
                            <option key={option} value={option}>
                                {currencyLabel(option)}
                            </option>
                        ))}
                    </select>
                </label>
                <input
                    autoComplete="off"
                    className="sheet-amount-input"
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-label="Amount"
                    autoFocus={!expense}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                />
            </div>
            <div className="sheet-fields">
                <label className="field">
                    <span>What was it</span>
                    <input
                        autoComplete="off"
                        className="input"
                        placeholder="Dinner"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                    />
                </label>
                <div className="sheet-pair">
                    <label className="field">
                        <span>Paid by</span>
                        <select className="input" value={paidBy} onChange={(event) => setPaidBy(event.target.value)}>
                            {trip.members.map((member) => (
                                <option key={member.id} value={member.id}>
                                    {member.self ? "You" : member.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    {mine && (
                        <label className="field">
                            <span>From</span>
                            <select className="input" value={account} onChange={(event) => setAccountId(event.target.value)}>
                                {accounts.map((one) => (
                                    <option key={one.id} value={one.id}>
                                        {one.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                </div>
                <label className="field">
                    <span>When</span>
                    <input
                        autoComplete="off"
                        className="input"
                        type="date"
                        max={today()}
                        value={day}
                        onChange={(event) => setDay(event.target.value)}
                    />
                </label>
                <div className="field">
                    <span>
                        Split between
                        {each !== undefined && ` · ${formatMoney(each, currency)} each`}
                    </span>
                    <div className="sheet-chips">
                        {trip.members.map((member) => (
                            <button
                                key={member.id}
                                className={`tag sheet-chip ${shares.includes(member.id) ? "selected" : ""}`}
                                aria-pressed={shares.includes(member.id)}
                                onClick={() => setShares(toggle(shares, member.id))}
                            >
                                {member.self ? "You" : member.name}
                            </button>
                        ))}
                    </div>
                </div>
                {tags.length > 0 && self && shares.includes(self.id) && (
                    <div className="field">
                        <span>Tags for your share</span>
                        <div className="sheet-chips">
                            {tags.map((tag) => (
                                <button
                                    key={tag.id}
                                    className={`tag sheet-chip ${tagIds.includes(tag.id) ? "selected" : ""}`}
                                    aria-pressed={tagIds.includes(tag.id)}
                                    onClick={() => setTagIds(toggle(tagIds, tag.id))}
                                >
                                    {tag.name}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {error && <span className="gate-error">{error.message}</span>}
                <div className="sheet-actions">
                    {expense && (
                        <button
                            className="btn btn-secondary sheet-remove"
                            aria-label={`Remove ${expense.name}`}
                            disabled={pending}
                            onClick={() => remove.mutate({ id: trip.id, expenseId: expense.id }, { onSuccess: onDone })}
                        >
                            <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                        </button>
                    )}
                    <button className="btn btn-secondary" onClick={onDone}>
                        Back
                    </button>
                    <button className="btn btn-primary sheet-save" disabled={blocked} onClick={submit}>
                        {save.isPending ? "Saving…" : value ? "Save expense" : "Enter an amount"}
                    </button>
                </div>
            </div>
        </>
    );
}

const OUTSIDE = "outside";

function SettleUp({ trip, plan }: { trip: Trip; plan: readonly TripTransfer[] }) {
    const accounts = (useAccounts().data ?? []).filter((account) => !account.tripId);
    const pay = useAddTripPayment();
    const undo = useDeleteTripPayment();
    const confirm = useConfirmTripPayment();
    const [accountId, setAccountId] = useState("");
    const [amounts, setAmounts] = useState<Record<string, string>>({});
    const self = trip.members.find((member) => member.self)?.id;
    const account = accountId || accounts[0]?.id || OUTSIDE;
    const through = account === OUTSIDE ? { outside: true } : { accountId: account };
    const involved =
        plan.some((step) => step.from === self || step.to === self) || trip.payments.some((payment) => payment.pending);
    const settled = trip.settledAt !== undefined || trip.managedBy !== undefined;
    const error = pay.error ?? undo.error ?? confirm.error;
    const keyOf = (step: TripTransfer) => `${step.from}-${step.to}`;
    const amountOf = (step: TripTransfer) => amounts[keyOf(step)] ?? (step.amount / 100).toFixed(2);

    function markPaid(step: TripTransfer) {
        const mine = step.from === self || step.to === self;
        const value = parsePositive(amountOf(step));
        if (value === undefined) return;
        setAmounts({});
        pay.mutate({
            id: trip.id,
            draft: {
                from: step.from,
                to: step.to,
                amount: euros(value),
                ...(mine ? through : {}),
                occurredAt: new Date().toISOString(),
            },
        });
    }

    if (plan.length === 0 && trip.payments.length === 0) return null;

    return (
        <div className="trip-section">
            <span className="kicker">Settle up</span>
            {plan.length === 0 && <span className="recent-empty">Everyone is square</span>}
            {!settled && involved && (
                <label className="trip-account">
                    Your side goes through
                    <select className="input" value={account} onChange={(event) => setAccountId(event.target.value)}>
                        {accounts.map((one) => (
                            <option key={one.id} value={one.id}>
                                {one.name}
                            </option>
                        ))}
                        <option value={OUTSIDE}>No account (settled outside lofit)</option>
                    </select>
                </label>
            )}
            {plan.map((step) => (
                <div key={keyOf(step)} className="acct-line">
                    <span>
                        {nameOf(trip.members, step.from)} → {nameOf(trip.members, step.to, "you")}
                    </span>
                    {settled ? (
                        <span className="acct-line-value">{formatMoney(step.amount, trip.currency)}</span>
                    ) : (
                        <input
                            autoComplete="off"
                            className="input trip-amount-input"
                            inputMode="decimal"
                            aria-label={`Amount ${nameOf(trip.members, step.from)} paid`}
                            value={amountOf(step)}
                            onChange={(event) => setAmounts({ ...amounts, [keyOf(step)]: event.target.value })}
                        />
                    )}
                    {!settled && (
                        <button
                            className="btn btn-ghost trip-inline"
                            disabled={pay.isPending || parsePositive(amountOf(step)) === undefined}
                            onClick={() => markPaid(step)}
                        >
                            Mark paid
                        </button>
                    )}
                </div>
            ))}
            {trip.payments.map((payment) => (
                <div key={payment.id} className="acct-line trip-paid">
                    <span>
                        {nameOf(trip.members, payment.from)} paid {nameOf(trip.members, payment.to, "you")} ·{" "}
                        {dayFormat.format(new Date(payment.occurredAt))}
                        {payment.pending &&
                            ` · ${payment.addedBy ? `${nameOf(trip.members, payment.addedBy)} says so` : "unconfirmed"}`}
                        {!payment.pending &&
                            !payment.accountId &&
                            (payment.from === self || payment.to === self) &&
                            " · outside lofit"}
                    </span>
                    <span className="acct-line-value">{formatMoney(payment.amount, trip.currency)}</span>
                    {!settled && payment.pending && (
                        <button
                            className="btn btn-ghost trip-inline"
                            disabled={confirm.isPending}
                            onClick={() => confirm.mutate({ id: trip.id, paymentId: payment.id, ...through })}
                        >
                            Confirm
                        </button>
                    )}
                    {!settled && (
                        <button
                            className="btn btn-ghost trip-inline"
                            disabled={undo.isPending}
                            onClick={() => undo.mutate({ id: trip.id, paymentId: payment.id })}
                        >
                            {payment.pending ? "Reject" : "Undo"}
                        </button>
                    )}
                </div>
            ))}
            {error && <span className="gate-error">{error.message}</span>}
        </div>
    );
}

export function TripLedger({ trip, onOpen, canOpen }: {
    trip: Pick<Trip, "currency" | "members" | "expenses">;
    onOpen?: ((expense: TripExpense) => void) | undefined;
    canOpen?: (expense: TripExpense) => boolean;
}) {
    const self = trip.members.find((member) => member.self)?.id;

    if (trip.expenses.length === 0) return <span className="recent-empty">No expenses yet</span>;

    return (
        <div className="recent">
            {[...trip.expenses].reverse().map((expense) => {
                const mine = self ? shareOf(expense, self) : undefined;
                const meta = [
                    `${nameOf(trip.members, expense.paidBy)} paid`,
                    expense.shares.length === trip.members.length
                        ? "everyone"
                        : expense.shares.map((id) => nameOf(trip.members, id, "you")).join(", "),
                    dayFormat.format(new Date(expense.occurredAt)),
                    ...(expense.addedBy ? [`added by ${nameOf(trip.members, expense.addedBy, "you")}`] : []),
                ].join(" · ");
                const row = (
                    <>
                        <span className="recent-text">
                            <span className="recent-name">{expense.name}</span>
                            <span className="recent-meta">{meta}</span>
                        </span>
                        <span className="recent-amount trip-amount">
                            {formatMoney(expense.amount, trip.currency)}
                            {mine !== undefined && (
                                <span className="recent-meta">
                                    {mine > 0 ? `your share ${formatMoney(mine, trip.currency)}` : "not yours"}
                                </span>
                            )}
                        </span>
                    </>
                );
                return onOpen && (canOpen?.(expense) ?? true) ? (
                    <button key={expense.id} className="recent-row trip-expense" onClick={() => onOpen(expense)}>
                        {row}
                    </button>
                ) : (
                    <div key={expense.id} className="recent-row">
                        {row}
                    </div>
                );
            })}
        </div>
    );
}

type ShareLinkProps = {
    create: string;
    hint: string;
    token: string | undefined;
    busy: boolean;
    onToggle: (on: boolean) => void;
};

function ShareLink({ create, hint, token, busy, onToggle }: ShareLinkProps) {
    const show = useToast();

    if (!token) {
        return (
            <button className="btn btn-secondary trip-start" disabled={busy} onClick={() => onToggle(true)}>
                {create}
            </button>
        );
    }

    async function copy(url: string) {
        try {
            await navigator.clipboard.writeText(url);
            show("Link copied");
        } catch {
            show("Copy the link from the box");
        }
    }

    return (
        <div className="trip-section trip-link-open">
            <div className="trip-share">
                <input
                    className="input"
                    readOnly
                    aria-label="Share link"
                    value={sharedTripUrl(token)}
                    onFocus={(event) => event.currentTarget.select()}
                />
                <button className="btn btn-secondary" onClick={() => void copy(sharedTripUrl(token))}>
                    Copy
                </button>
            </div>
            <span className="sheet-hint">{hint}</span>
            <button className="btn btn-ghost trip-inline trip-start" disabled={busy} onClick={() => onToggle(false)}>
                Turn this link off
            </button>
        </div>
    );
}

type Props = {
    tripId: string;
    onClose: () => void;
};

export function TripSheet({ tripId, onClose }: Props) {
    const trip = useTrips().data?.find((one) => one.id === tripId);
    const update = useUpdateTrip();
    const addMember = useAddTripMember();
    const removeTrip = useDeleteTrip();
    const show = useToast();
    const [editing, setEditing] = useState<TripExpense | "new" | null>(null);
    const [person, setPerson] = useState<string | undefined>(undefined);
    const [confirming, setConfirming] = useState(false);

    if (!trip) return null;

    const self = trip.members.find((member) => member.self);
    const balances = tripBalances(trip);
    const plan = settlePlan(balances);
    const managed = trip.managedBy !== undefined;
    const settled = trip.settledAt !== undefined || managed;
    const standing = self ? (balances.get(self.id) ?? (0 as Cents)) : (0 as Cents);
    const error = update.error ?? addMember.error ?? removeTrip.error;

    function savePerson() {
        const name = person?.trim();
        setPerson(undefined);
        if (name && trip) addMember.mutate({ id: trip.id, name });
    }

    if (editing) {
        return (
            <Sheet label="Expense" onClose={onClose}>
                <ExpenseForm
                    trip={trip}
                    expense={editing === "new" ? undefined : editing}
                    onDone={() => setEditing(null)}
                />
            </Sheet>
        );
    }

    return (
        <Sheet label={trip.name} onClose={onClose}>
            <div className="sheet-head">
                <h4 className="sheet-title">{trip.name}</h4>
                <span className="sheet-note">
                    {managed ? `Managed in ${trip.managedBy}` : settled ? "Settled" : `${trip.members.length} people`}
                </span>
            </div>

            <div className="trip-section">
                <div className="acct-line">
                    <span className="acct-line-label">Total</span>
                    <span className="acct-line-value">{formatMoney(tripTotal(trip), trip.currency)}</span>
                </div>
                {self && (
                    <div className="acct-line">
                        <span className="acct-line-label">Your share</span>
                        <span className="acct-line-value">{formatMoney(memberSpend(trip, self.id), trip.currency)}</span>
                    </div>
                )}
                <div className="acct-line">
                    <span className="acct-line-label">Where you stand</span>
                    <span className="acct-line-value">{tripStanding(standing, trip.currency)}</span>
                </div>
            </div>

            <div className="trip-section">
                <span className="kicker">People</span>
                {trip.members.map((member) => {
                    const balance = balances.get(member.id) ?? (0 as Cents);
                    return (
                        <div key={member.id} className="acct-line">
                            <span>{member.self ? `${member.name} (you)` : member.name}</span>
                            <span className="recent-meta">spent {formatMoney(memberSpend(trip, member.id), trip.currency)}</span>
                            <span className={`acct-line-value ${balance < 0 ? "negative" : ""}`}>
                                {balance !== 0 &&
                                    `${balance > 0 ? "gets back" : "owes"} ${formatMoney(Math.abs(balance) as Cents, trip.currency)}`}
                            </span>
                        </div>
                    );
                })}
                {!settled &&
                    (person === undefined ? (
                        <button className="btn btn-ghost trip-inline trip-start" onClick={() => setPerson("")}>
                            + Add a person
                        </button>
                    ) : (
                        <span className="sheet-new-group">
                            <input
                                autoComplete="off"
                                className="input sheet-new-tag"
                                autoFocus
                                placeholder="Name"
                                value={person}
                                onChange={(event) => setPerson(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") savePerson();
                                    if (event.key === "Escape") {
                                        event.stopPropagation();
                                        setPerson(undefined);
                                    }
                                }}
                            />
                            <button className="btn btn-ghost" onClick={savePerson}>
                                Add
                            </button>
                        </span>
                    ))}
            </div>

            <SettleUp trip={trip} plan={plan} />

            <div className="trip-section">
                <span className="kicker">Expenses</span>
                <TripLedger trip={trip} onOpen={settled ? undefined : setEditing} />
            </div>

            <div className="trip-section">
                <span className="kicker">Share</span>
                <div className="trip-links">
                    <ShareLink
                        create="Create a view-only link"
                        hint="Anyone with this link sees the names, expenses and balances here, and nothing else of yours."
                        token={trip.shareToken}
                        busy={update.isPending}
                        onToggle={(shared) => update.mutate({ id: trip.id, patch: { shared } })}
                    />
                    {!managed && (
                        <ShareLink
                            create="Create a link friends can edit"
                            hint="Anyone with this link can also join, add expenses, change the ones you didn't pay and record payments. Their expenses count in your spending straight away; payments to or from you wait for your confirmation."
                            token={trip.editToken}
                            busy={update.isPending}
                            onToggle={(editable) => update.mutate({ id: trip.id, patch: { editable } })}
                        />
                    )}
                </div>
            </div>

            {error && <span className="gate-error">{error.message}</span>}

            {managed ? (
                <span className="sheet-note">
                    This comes from {trip.managedBy}, so expenses and payments are changed there. To edit it here, stop
                    tracking the trip in {trip.managedBy}.
                </span>
            ) : confirming ? (
                <div className="trip-section">
                    <span className="sheet-warning">
                        Deleting {trip.name} removes its expenses and payments from your accounts and spending.
                    </span>
                    <div className="sheet-actions">
                        <button className="btn btn-secondary" onClick={() => setConfirming(false)}>
                            Keep it
                        </button>
                        <button
                            className="btn btn-primary sheet-save"
                            disabled={removeTrip.isPending}
                            onClick={() =>
                                removeTrip.mutate(trip.id, {
                                    onSuccess: () => {
                                        show(`Deleted ${trip.name}`);
                                        onClose();
                                    },
                                })
                            }
                        >
                            Delete
                        </button>
                    </div>
                </div>
            ) : (
                <div className="sheet-actions">
                    <button
                        className="btn btn-secondary sheet-remove"
                        aria-label={`Delete ${trip.name}`}
                        onClick={() => setConfirming(true)}
                    >
                        <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                    </button>
                    <button
                        className="btn btn-secondary"
                        disabled={update.isPending}
                        onClick={() => update.mutate({ id: trip.id, patch: { settled: !settled } })}
                    >
                        {settled ? "Reopen" : "Mark settled"}
                    </button>
                    {!settled && (
                        <button className="btn btn-primary sheet-save" onClick={() => setEditing("new")}>
                            Add expense
                        </button>
                    )}
                </div>
            )}
        </Sheet>
    );
}
