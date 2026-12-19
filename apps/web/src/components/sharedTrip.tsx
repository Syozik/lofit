import {
    useAddSharedPayment,
    useDeleteSharedExpense,
    useDeleteSharedPayment,
    useJoinSharedTrip,
    useSaveSharedExpense,
    useSharedTrip,
} from "@lofit/api";
import {
    CURRENCIES,
    currencyLabel,
    currencySymbol,
    euros,
    formatMoney,
    memberSpend,
    settlePlan,
    tripBalances,
    tripTotal,
} from "@lofit/domain";
import type { Cents, Currency, SharedTrip as Shared, TripExpense, TripTransfer } from "@lofit/domain";
import { dayFormat, parsePositive } from "@lofit/view";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Sheet } from "./sheet";
import { TripLedger } from "./tripSheet";

function remembered(token: string): string | null {
    try {
        return localStorage.getItem(`lofit-trip-${token}`);
    } catch {
        return null;
    }
}

function remember(token: string, memberId: string | null): void {
    try {
        if (memberId) localStorage.setItem(`lofit-trip-${token}`, memberId);
        else localStorage.removeItem(`lofit-trip-${token}`);
    } catch {
        return;
    }
}

function today(): string {
    return new Date().toISOString().slice(0, 10);
}

type FormProps = {
    token: string;
    trip: Shared;
    me: string;
    expense?: TripExpense | undefined;
    onDone: () => void;
};

function ExpenseForm({ token, trip, me, expense, onDone }: FormProps) {
    const save = useSaveSharedExpense();
    const remove = useDeleteSharedExpense();
    const payers = trip.members.filter((member) => !member.self);
    const typed = expense?.original ?? expense;

    const [name, setName] = useState(expense?.name ?? "");
    const [amount, setAmount] = useState(typed ? (typed.amount / 100).toFixed(2) : "");
    const [currency, setCurrency] = useState<Currency>(expense?.original?.currency ?? trip.currency);
    const [paidBy, setPaidBy] = useState(
        expense?.paidBy ?? (payers.some((member) => member.id === me) ? me : (payers[0]?.id ?? "")),
    );
    const [shares, setShares] = useState<readonly string[]>(expense?.shares ?? trip.members.map((member) => member.id));
    const [day, setDay] = useState(expense?.occurredAt.slice(0, 10) ?? today());

    const value = parsePositive(amount);
    const pending = save.isPending || remove.isPending;
    const blocked = pending || !name.trim() || value === undefined || shares.length === 0 || !paidBy;
    const each = value !== undefined && shares.length > 0 ? euros(value / shares.length) : undefined;
    const error = save.error ?? remove.error;

    function submit() {
        if (blocked || value === undefined) return;
        save.mutate(
            {
                token,
                ...(expense ? { expenseId: expense.id } : {}),
                draft: {
                    name: name.trim(),
                    amount: euros(value),
                    ...(currency === trip.currency ? {} : { currency }),
                    paidBy,
                    shares: trip.members.map((member) => member.id).filter((id) => shares.includes(id)),
                    occurredAt:
                        expense && day === expense.occurredAt.slice(0, 10)
                            ? expense.occurredAt
                            : `${day}T${new Date().toISOString().slice(11)}`,
                    by: me,
                },
            },
            { onSuccess: onDone },
        );
    }

    return (
        <Sheet label="Expense" onClose={onDone}>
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
                            {payers.map((member) => (
                                <option key={member.id} value={member.id}>
                                    {member.id === me ? `${member.name} (you)` : member.name}
                                </option>
                            ))}
                        </select>
                    </label>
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
                </div>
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
                                onClick={() =>
                                    setShares(
                                        shares.includes(member.id)
                                            ? shares.filter((id) => id !== member.id)
                                            : [...shares, member.id],
                                    )
                                }
                            >
                                {member.name}
                            </button>
                        ))}
                    </div>
                </div>
                {error && <span className="gate-error">{error.message}</span>}
                <div className="sheet-actions">
                    {expense && (
                        <button
                            className="btn btn-secondary sheet-remove"
                            aria-label={`Remove ${expense.name}`}
                            disabled={pending}
                            onClick={() => remove.mutate({ token, expenseId: expense.id }, { onSuccess: onDone })}
                        >
                            <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                        </button>
                    )}
                    <button className="btn btn-secondary" onClick={onDone}>
                        Cancel
                    </button>
                    <button className="btn btn-primary sheet-save" disabled={blocked} onClick={submit}>
                        {save.isPending ? "Saving…" : value ? "Save expense" : "Enter an amount"}
                    </button>
                </div>
            </div>
        </Sheet>
    );
}

type PaymentProps = {
    token: string;
    trip: Shared;
    me: string;
    direction: "paid" | "received";
    plan: readonly TripTransfer[];
    onDone: () => void;
};

function PaymentForm({ token, trip, me, direction, plan, onDone }: PaymentProps) {
    const pay = useAddSharedPayment();
    const others = trip.members.filter((member) => member.id !== me);
    const owner = trip.members.find((member) => member.self);
    const debts = plan.filter((step) => (direction === "paid" ? step.from === me : step.to === me));
    const debtWith = (id: string) => debts.find((step) => (direction === "paid" ? step.to : step.from) === id);

    const [other, setOther] = useState(others.find((member) => debtWith(member.id))?.id ?? others[0]?.id ?? "");
    const [typed, setTyped] = useState<string | undefined>(undefined);
    const [day, setDay] = useState(today());

    const debt = debtWith(other);
    const amount = typed ?? (debt ? (debt.amount / 100).toFixed(2) : "");
    const value = parsePositive(amount);
    const blocked = pay.isPending || value === undefined || !other;

    function submit() {
        if (blocked || value === undefined) return;
        pay.mutate(
            {
                token,
                draft: {
                    from: direction === "paid" ? me : other,
                    to: direction === "paid" ? other : me,
                    amount: euros(value),
                    occurredAt: `${day}T${new Date().toISOString().slice(11)}`,
                    by: me,
                },
            },
            { onSuccess: onDone },
        );
    }

    return (
        <Sheet label="Payment" onClose={onDone}>
            <div className="sheet-head">
                <h4 className="sheet-title">{direction === "paid" ? "I paid someone" : "Someone paid me"}</h4>
                <span className="sheet-note">{trip.name}</span>
            </div>
            <div className="sheet-amount">
                <span className="sheet-currency">{currencySymbol(trip.currency)}</span>
                <input
                    autoComplete="off"
                    className="sheet-amount-input"
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-label="Amount"
                    autoFocus
                    value={amount}
                    onChange={(event) => setTyped(event.target.value)}
                />
            </div>
            <div className="sheet-fields">
                <div className="sheet-pair">
                    <label className="field">
                        <span>{direction === "paid" ? "Paid to" : "Paid by"}</span>
                        <select className="input" value={other} onChange={(event) => setOther(event.target.value)}>
                            {others.map((member) => (
                                <option key={member.id} value={member.id}>
                                    {member.name}
                                </option>
                            ))}
                        </select>
                    </label>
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
                </div>
                {owner && other === owner.id && (
                    <span className="sheet-hint">
                        This counts straight away and shows as awaiting confirmation until {owner.name} confirms it.
                    </span>
                )}
                {pay.isError && <span className="gate-error">{pay.error.message}</span>}
                <div className="sheet-actions">
                    <button className="btn btn-secondary" onClick={onDone}>
                        Cancel
                    </button>
                    <button className="btn btn-primary sheet-save" disabled={blocked} onClick={submit}>
                        {pay.isPending ? "Saving…" : value ? "Save payment" : "Enter an amount"}
                    </button>
                </div>
            </div>
        </Sheet>
    );
}

function Join({ token, trip, onJoined }: { token: string; trip: Shared; onJoined: (memberId: string) => void }) {
    const join = useJoinSharedTrip();
    const [name, setName] = useState("");

    function add() {
        if (!name.trim() || join.isPending) return;
        join.mutate({ token, name: name.trim() }, { onSuccess: (joined) => onJoined(joined.memberId) });
    }

    return (
        <div className="section panel">
            <span className="kicker accent">Who are you?</span>
            <div className="sheet-chips">
                {trip.members.map((member) => (
                    <button key={member.id} className="tag sheet-chip" onClick={() => onJoined(member.id)}>
                        {member.name}
                    </button>
                ))}
            </div>
            <span className="sheet-hint">Pick your name to add what you paid for.</span>
            <label className="sheet-new-group sheet-hint">
                Not listed?
                <input
                    autoComplete="off"
                    className="input sheet-new-tag"
                    placeholder="Your name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") add();
                    }}
                />
                {name.trim() && (
                    <button className="btn btn-ghost" disabled={join.isPending} onClick={add}>
                        Join
                    </button>
                )}
            </label>
            {join.isError && <span className="gate-error">{join.error.message}</span>}
        </div>
    );
}

export function SharedTrip({ token }: { token: string }) {
    const { data, isPending, isError } = useSharedTrip(token);
    const [claimed, setClaimed] = useState(() => remembered(token));
    const [editing, setEditing] = useState<TripExpense | "new" | null>(null);
    const [paying, setPaying] = useState<"paid" | "received" | null>(null);
    const undo = useDeleteSharedPayment();

    if (isPending) return <main className="gate" />;
    if (isError) {
        return (
            <main className="gate">
                <div className="gate-card">
                    <div className="gate-head">
                        <span className="wordmark">lofit</span>
                        <span className="gate-note">This is no longer shared.</span>
                    </div>
                </div>
            </main>
        );
    }

    const me = data.canEdit ? data.members.find((member) => member.id === claimed) : undefined;
    const owner = data.members.find((member) => member.self);
    const trip = { ...data, members: data.members.map((member) => ({ ...member, self: member.id === me?.id })) };
    const balances = tripBalances(trip);
    const plan = settlePlan(balances);
    const name = (id: string) => trip.members.find((member) => member.id === id)?.name ?? "Someone";
    const open = data.canEdit && !data.settledAt;
    const mine = plan.filter((step) => step.from === me?.id || step.to === me?.id);
    const others = plan.filter((step) => !mine.includes(step));
    const called = (id: string, own: string) => (id === me?.id ? own : name(id));
    const involves = (payment: { from: string; to: string }) => payment.from === owner?.id || payment.to === owner?.id;

    function claim(memberId: string | null) {
        remember(token, memberId);
        setClaimed(memberId);
    }

    return (
        <main className="shared-trip">
            <div className="shared-trip-scroll">
                <div className="shared-trip-page">
                    <div className="gate-head">
                        <span className="kicker">{trip.settledAt ? "Settled shared expense" : "Shared expense"}</span>
                        <h1 className="shared-trip-name">{trip.name}</h1>
                        <span className="accounts-total">{formatMoney(tripTotal(trip), trip.currency)}</span>
                    </div>

                    {open && !me && <Join token={token} trip={data} onJoined={claim} />}

                    {open && me && (
                        <div className="section panel">
                            <span className="kicker accent">
                                You are {me.name}
                                <button className="btn btn-ghost trip-inline" onClick={() => claim(null)}>
                                    Not you?
                                </button>
                            </span>
                            {mine.length === 0 && <span className="recent-empty">You're all square</span>}
                            {mine.map((step) => (
                                <div key={`${step.from}-${step.to}`} className="acct-line">
                                    <span>
                                        {step.from === me.id ? `You owe ${name(step.to)}` : `${name(step.from)} owes you`}
                                    </span>
                                    <span className={`acct-line-value ${step.from === me.id ? "negative" : ""}`}>
                                        {formatMoney(step.amount, trip.currency)}
                                    </span>
                                </div>
                            ))}
                            <div className="shared-trip-actions">
                                <button className="btn btn-primary" onClick={() => setEditing("new")}>
                                    I paid for something
                                </button>
                                <button className="btn btn-secondary" onClick={() => setPaying("paid")}>
                                    I paid someone
                                </button>
                                <button className="btn btn-secondary" onClick={() => setPaying("received")}>
                                    Someone paid me
                                </button>
                            </div>
                        </div>
                    )}

                    {(open && me ? others.length > 0 : true) && (
                        <div className="section panel">
                            <span className="kicker">{open && me ? "Between the others" : "Who pays whom"}</span>
                            {plan.length === 0 && <span className="recent-empty">Everyone is square</span>}
                            {(open && me ? others : plan).map((step) => (
                                <div key={`${step.from}-${step.to}`} className="acct-line">
                                    <span>
                                        {name(step.from)} → {name(step.to)}
                                    </span>
                                    <span className="acct-line-value">{formatMoney(step.amount, trip.currency)}</span>
                                </div>
                            ))}
                        </div>
                    )}

                    {trip.payments.length > 0 && (
                        <div className="section panel">
                            <span className="kicker">Payments</span>
                            {[...trip.payments].reverse().map((payment) => (
                                <div key={payment.id} className="acct-line trip-paid">
                                    <span>
                                        {called(payment.from, "You")} paid {called(payment.to, "you")} ·{" "}
                                        {dayFormat.format(new Date(payment.occurredAt))}
                                        {payment.pending && owner && ` · awaiting ${owner.name}`}
                                    </span>
                                    <span className="acct-line-value">{formatMoney(payment.amount, trip.currency)}</span>
                                    {open && me && payment.addedBy && (payment.pending || !involves(payment)) && (
                                        <button
                                            className="btn btn-ghost trip-inline"
                                            disabled={undo.isPending}
                                            onClick={() => undo.mutate({ token, paymentId: payment.id })}
                                        >
                                            Undo
                                        </button>
                                    )}
                                </div>
                            ))}
                            {undo.isError && <span className="gate-error">{undo.error.message}</span>}
                        </div>
                    )}

                    <div className="section panel">
                        <span className="kicker">People</span>
                        {trip.members.map((member) => {
                            const balance = balances.get(member.id) ?? (0 as Cents);
                            return (
                                <div key={member.id} className="acct-line">
                                    <span>{member.self ? `${member.name} (you)` : member.name}</span>
                                    <span className="recent-meta">
                                        spent {formatMoney(memberSpend(trip, member.id), trip.currency)}
                                    </span>
                                    <span className={`acct-line-value ${balance < 0 ? "negative" : ""}`}>
                                        {balance !== 0 &&
                                            `${balance > 0 ? "gets back" : "owes"} ${formatMoney(Math.abs(balance) as Cents, trip.currency)}`}
                                    </span>
                                </div>
                            );
                        })}
                    </div>

                    <div className="section panel">
                        <span className="kicker">Expenses</span>
                        <TripLedger
                            trip={trip}
                            onOpen={open && me ? setEditing : undefined}
                            canOpen={(expense) => expense.paidBy !== owner?.id}
                        />
                        {open && me && owner && (
                            <span className="sheet-hint">Only {owner.name} can change what {owner.name} paid.</span>
                        )}
                    </div>

                    <span className="gate-note">
                        Shared from <a href="/about">lofit</a>
                    </span>
                </div>
            </div>

            {editing && me && (
                <ExpenseForm
                    token={token}
                    trip={data}
                    me={me.id}
                    expense={editing === "new" ? undefined : editing}
                    onDone={() => setEditing(null)}
                />
            )}
            {paying && me && (
                <PaymentForm
                    token={token}
                    trip={data}
                    me={me.id}
                    direction={paying}
                    plan={plan}
                    onDone={() => setPaying(null)}
                />
            )}
        </main>
    );
}
