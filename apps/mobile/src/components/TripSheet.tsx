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
import { useState } from "react";
import { Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { API_URL } from "../config";
import { today, toInstant } from "../days";
import type { Colors } from "../theme";
import { fonts, space, useStyles } from "../theme";
import { AmountInput } from "./AmountInput";
import { Button } from "./Button";
import { Chip, ChipRow } from "./Choices";
import { CURRENCY_OPTIONS } from "./CurrencyPicker";
import { Field, makeFieldStyles } from "./Field";
import { pickDay } from "./RangePicker";
import { Select } from "./Select";
import { Sheet, SheetActions } from "./Sheet";
import { useToast } from "./Toast";

export function tripStanding(balance: Cents, currency: Currency): string {
    if (balance === 0) return "All square";
    return `${balance > 0 ? "You're owed" : "You owe"} ${formatMoney(Math.abs(balance) as Cents, currency)}`;
}

function nameOf(members: readonly TripMember[], id: string, own = "You"): string {
    const member = members.find((one) => one.id === id);
    return member ? (member.self ? own : member.name) : "Someone";
}

function toggled(list: readonly string[], id: string): string[] {
    return list.includes(id) ? list.filter((one) => one !== id) : [...list, id];
}

function usePayingAccounts() {
    return (useAccounts().data ?? []).filter((account) => !account.tripId);
}

type NewTripProps = {
    onClose: () => void;
    onCreated: (trip: Trip) => void;
};

export function NewTripSheet({ onClose, onCreated }: NewTripProps) {
    const styles = useStyles(makeStyles);
    const fieldStyles = useStyles(makeFieldStyles);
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
        <Sheet title="New shared expense" onClose={onClose}>
            <Field label="Name" placeholder="Lisbon in May" value={name} onChangeText={setName} autoFocus />
            <Field label="Your name" value={own} onChangeText={setSelfName} />
            <Select label="Settled in" value={currency} options={CURRENCY_OPTIONS} onChange={setCurrency} />
            <View style={styles.section}>
                <Text style={styles.label}>Who else is coming</Text>
                <ChipRow>
                    {people.map((one, index) => (
                        <Chip
                            key={`${one}-${index}`}
                            label={`${one} ×`}
                            selected
                            onPress={() => setPeople(people.filter((_, at) => at !== index))}
                        />
                    ))}
                    <TextInput
                        style={[fieldStyles.input, styles.person]}
                        placeholder="Add a name"
                        value={person}
                        onChangeText={setPerson}
                        onSubmitEditing={addPerson}
                        onBlur={addPerson}
                        submitBehavior="submit"
                        autoComplete="off"
                    />
                </ChipRow>
            </View>
            {addTrip.isError && <Text style={styles.error}>{addTrip.error.message}</Text>}
            <SheetActions>
                <Button variant="secondary" label="Cancel" onPress={onClose} style={styles.grow} />
                <Button
                    label={addTrip.isPending ? "Saving…" : "Start"}
                    disabled={blocked}
                    onPress={save}
                    style={styles.grow2}
                />
            </SheetActions>
        </Sheet>
    );
}

type ExpenseFormProps = {
    trip: Trip;
    expense?: TripExpense | undefined;
    onDone: () => void;
};

function ExpenseForm({ trip, expense, onDone }: ExpenseFormProps) {
    const styles = useStyles(makeStyles);
    const fieldStyles = useStyles(makeFieldStyles);
    const accounts = usePayingAccounts();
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
            <AmountInput
                label="Amount"
                value={amount}
                onChange={setAmount}
                autoFocus={!expense}
                prefix={currencySymbol(currency)}
            />
            <Select label="Currency" value={currency} options={CURRENCY_OPTIONS} onChange={setCurrency} />
            <Field label="What was it" placeholder="Dinner" value={name} onChangeText={setName} />
            <Select
                label="Paid by"
                value={paidBy}
                options={trip.members.map((member) => ({ value: member.id, label: member.self ? "You" : member.name }))}
                onChange={setPaidBy}
            />
            {mine && (
                <Select
                    label="From"
                    value={account}
                    options={[
                        ...accounts.map((one) => ({ value: one.id, label: one.name })),
                        { value: OUTSIDE, label: "No account (settled outside lofit)" },
                    ]}
                    onChange={setAccountId}
                />
            )}
            <View style={styles.section}>
                <Text style={styles.label}>When</Text>
                <Pressable
                    style={[fieldStyles.input, styles.date]}
                    onPress={() => pickDay(day, setDay, { max: today() })}
                >
                    <Text style={styles.dateText}>{dayFormat.format(new Date(`${day}T00:00:00Z`))}</Text>
                </Pressable>
            </View>
            <View style={styles.section}>
                <Text style={styles.label}>
                    Split between
                    {each !== undefined ? ` · ${formatMoney(each, currency)} each` : ""}
                </Text>
                <ChipRow>
                    {trip.members.map((member) => (
                        <Chip
                            key={member.id}
                            label={member.self ? "You" : member.name}
                            selected={shares.includes(member.id)}
                            onPress={() => setShares(toggled(shares, member.id))}
                        />
                    ))}
                </ChipRow>
            </View>
            {tags.length > 0 && self && shares.includes(self.id) && (
                <View style={styles.section}>
                    <Text style={styles.label}>Tags for your share</Text>
                    <ChipRow>
                        {tags.map((tag) => (
                            <Chip
                                key={tag.id}
                                label={tag.name}
                                selected={tagIds.includes(tag.id)}
                                onPress={() => setTagIds(toggled(tagIds, tag.id))}
                            />
                        ))}
                    </ChipRow>
                </View>
            )}
            {error && <Text style={styles.error}>{error.message}</Text>}
            <SheetActions>
                {expense && (
                    <Button
                        variant="danger"
                        label="Remove"
                        disabled={pending}
                        onPress={() => remove.mutate({ id: trip.id, expenseId: expense.id }, { onSuccess: onDone })}
                    />
                )}
                <Button variant="secondary" label="Back" onPress={onDone} style={styles.grow} />
                <Button
                    label={save.isPending ? "Saving…" : value ? "Save" : "Enter an amount"}
                    disabled={blocked}
                    onPress={submit}
                    style={styles.grow2}
                />
            </SheetActions>
        </>
    );
}

const OUTSIDE = "outside";

function SettleUp({ trip, plan }: { trip: Trip; plan: readonly TripTransfer[] }) {
    const styles = useStyles(makeStyles);
    const accounts = usePayingAccounts();
    const pay = useAddTripPayment();
    const undo = useDeleteTripPayment();
    const confirm = useConfirmTripPayment();
    const fieldStyles = useStyles(makeFieldStyles);
    const [accountId, setAccountId] = useState("");
    const [amounts, setAmounts] = useState<Record<string, string>>({});
    const self = trip.members.find((member) => member.self)?.id;
    const account = accountId || accounts[0]?.id || OUTSIDE;
    const through = account === OUTSIDE ? { outside: true } : { accountId: account };
    const involves = (step: TripTransfer) => step.from === self || step.to === self;
    const settled = trip.settledAt !== undefined || trip.managedBy !== undefined;
    const error = pay.error ?? undo.error ?? confirm.error;
    const keyOf = (step: TripTransfer) => `${step.from}-${step.to}`;
    const amountOf = (step: TripTransfer) => amounts[keyOf(step)] ?? (step.amount / 100).toFixed(2);
    const awaiting = trip.payments.some((payment) => payment.pending);

    function markPaid(step: TripTransfer) {
        const value = parsePositive(amountOf(step));
        if (value === undefined) return;
        setAmounts({});
        pay.mutate({
            id: trip.id,
            draft: {
                from: step.from,
                to: step.to,
                amount: euros(value),
                ...(involves(step) ? through : {}),
                occurredAt: new Date().toISOString(),
            },
        });
    }

    if (plan.length === 0 && trip.payments.length === 0) return null;

    return (
        <View style={styles.section}>
            <Text style={styles.kicker}>Settle up</Text>
            {plan.length === 0 && <Text style={styles.empty}>Everyone is square</Text>}
            {!settled && (plan.some(involves) || awaiting) && (
                <Select
                    label="Your side goes through"
                    value={account}
                    options={accounts.map((one) => ({ value: one.id, label: one.name }))}
                    onChange={setAccountId}
                />
            )}
            {plan.map((step) => (
                <View key={keyOf(step)} style={styles.line}>
                    <Text style={styles.lineText}>
                        {nameOf(trip.members, step.from)} → {nameOf(trip.members, step.to, "you")}
                    </Text>
                    {settled ? (
                        <Text style={styles.lineValue}>{formatMoney(step.amount, trip.currency)}</Text>
                    ) : (
                        <TextInput
                            style={[fieldStyles.input, styles.amount]}
                            keyboardType="decimal-pad"
                            accessibilityLabel={`Amount ${nameOf(trip.members, step.from)} paid`}
                            value={amountOf(step)}
                            onChangeText={(text) => setAmounts({ ...amounts, [keyOf(step)]: text })}
                        />
                    )}
                    {!settled && (
                        <Pressable
                            hitSlop={8}
                            disabled={
                                pay.isPending ||
                                parsePositive(amountOf(step)) === undefined ||
                                (involves(step) && !account)
                            }
                            onPress={() => markPaid(step)}
                        >
                            <Text style={styles.link}>Mark paid</Text>
                        </Pressable>
                    )}
                </View>
            ))}
            {trip.payments.map((payment) => (
                <View key={payment.id} style={styles.line}>
                    <Text style={[styles.lineText, styles.quiet]}>
                        {nameOf(trip.members, payment.from)} paid {nameOf(trip.members, payment.to, "you")} ·{" "}
                        {dayFormat.format(new Date(payment.occurredAt))}
                        {payment.pending
                            ? ` · ${payment.addedBy ? `${nameOf(trip.members, payment.addedBy)} says so` : "unconfirmed"}`
                            : !payment.accountId && (payment.from === self || payment.to === self)
                              ? " · outside lofit"
                              : ""}
                    </Text>
                    <Text style={[styles.lineValue, styles.quiet]}>{formatMoney(payment.amount, trip.currency)}</Text>
                    {!settled && payment.pending && (
                        <Pressable
                            hitSlop={8}
                            disabled={confirm.isPending}
                            onPress={() => confirm.mutate({ id: trip.id, paymentId: payment.id, ...through })}
                        >
                            <Text style={styles.link}>Confirm</Text>
                        </Pressable>
                    )}
                    {!settled && (
                        <Pressable
                            hitSlop={8}
                            disabled={undo.isPending}
                            onPress={() => undo.mutate({ id: trip.id, paymentId: payment.id })}
                        >
                            <Text style={styles.link}>{payment.pending ? "Reject" : "Undo"}</Text>
                        </Pressable>
                    )}
                </View>
            ))}
            {error && <Text style={styles.error}>{error.message}</Text>}
        </View>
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
    const styles = useStyles(makeStyles);

    if (!token) return <Button variant="secondary" label={create} disabled={busy} onPress={() => onToggle(true)} />;

    const url = `${API_URL}/t/${token}`;

    return (
        <View style={styles.section}>
            <Text style={styles.url} numberOfLines={1} selectable>
                {url}
            </Text>
            <Text style={styles.hint}>{hint}</Text>
            <View style={styles.linkRow}>
                <Pressable hitSlop={8} onPress={() => void Share.share({ message: url }).catch(() => undefined)}>
                    <Text style={styles.link}>Send link</Text>
                </Pressable>
                <Pressable hitSlop={8} disabled={busy} onPress={() => onToggle(false)}>
                    <Text style={styles.link}>Turn this link off</Text>
                </Pressable>
            </View>
        </View>
    );
}

type Props = {
    tripId: string;
    onClose: () => void;
};

export function TripSheet({ tripId, onClose }: Props) {
    const styles = useStyles(makeStyles);
    const fieldStyles = useStyles(makeFieldStyles);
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
            <Sheet title={editing === "new" ? "Add expense" : "Edit expense"} note={trip.name} onClose={onClose}>
                <ExpenseForm
                    trip={trip}
                    expense={editing === "new" ? undefined : editing}
                    onDone={() => setEditing(null)}
                />
            </Sheet>
        );
    }

    return (
        <Sheet title={trip.name} note={managed ? `Managed in ${trip.managedBy}` : settled ? "Settled" : `${trip.members.length} people`} onClose={onClose}>
            <View style={styles.section}>
                <View style={styles.line}>
                    <Text style={[styles.lineText, styles.quiet]}>Total</Text>
                    <Text style={styles.lineValue}>{formatMoney(tripTotal(trip), trip.currency)}</Text>
                </View>
                {self && (
                    <View style={styles.line}>
                        <Text style={[styles.lineText, styles.quiet]}>Your share</Text>
                        <Text style={styles.lineValue}>{formatMoney(memberSpend(trip, self.id), trip.currency)}</Text>
                    </View>
                )}
                <View style={styles.line}>
                    <Text style={[styles.lineText, styles.quiet]}>Where you stand</Text>
                    <Text style={styles.lineValue}>{tripStanding(standing, trip.currency)}</Text>
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.kicker}>People</Text>
                {trip.members.map((member) => {
                    const balance = balances.get(member.id) ?? (0 as Cents);
                    return (
                        <View key={member.id} style={styles.line}>
                            <Text style={styles.lineText} numberOfLines={1}>
                                {member.self ? `${member.name} (you)` : member.name}
                                <Text style={styles.meta}>
                                    {"  "}spent {formatMoney(memberSpend(trip, member.id), trip.currency)}
                                </Text>
                            </Text>
                            <Text style={[styles.lineValue, balance < 0 && styles.quiet]}>
                                {balance === 0
                                    ? ""
                                    : `${balance > 0 ? "gets back" : "owes"} ${formatMoney(Math.abs(balance) as Cents, trip.currency)}`}
                            </Text>
                        </View>
                    );
                })}
                {!settled &&
                    (person === undefined ? (
                        <Pressable hitSlop={8} onPress={() => setPerson("")}>
                            <Text style={styles.link}>+ Add a person</Text>
                        </Pressable>
                    ) : (
                        <TextInput
                            style={[fieldStyles.input, styles.person]}
                            autoFocus
                            placeholder="Name"
                            value={person}
                            onChangeText={setPerson}
                            onSubmitEditing={savePerson}
                            onBlur={savePerson}
                            autoComplete="off"
                        />
                    ))}
            </View>

            <SettleUp trip={trip} plan={settlePlan(balances)} />

            <View style={styles.section}>
                <Text style={styles.kicker}>Expenses</Text>
                {trip.expenses.length === 0 && <Text style={styles.empty}>No expenses yet</Text>}
                {[...trip.expenses].reverse().map((expense) => {
                    const mine = self ? shareOf(expense, self.id) : undefined;
                    const meta = [
                        `${nameOf(trip.members, expense.paidBy)} paid`,
                        expense.shares.length === trip.members.length
                            ? "everyone"
                            : expense.shares.map((id) => nameOf(trip.members, id, "you")).join(", "),
                        dayFormat.format(new Date(expense.occurredAt)),
                        ...(expense.addedBy ? [`added by ${nameOf(trip.members, expense.addedBy, "you")}`] : []),
                    ].join(" · ");
                    return (
                        <Pressable
                            key={expense.id}
                            disabled={settled}
                            onPress={() => setEditing(expense)}
                            style={({ pressed }) => [styles.expense, pressed && styles.pressed]}
                        >
                            <View style={styles.expenseText}>
                                <Text style={styles.expenseName} numberOfLines={1}>
                                    {expense.name}
                                </Text>
                                <Text style={styles.meta} numberOfLines={1}>
                                    {meta}
                                </Text>
                            </View>
                            <View style={styles.expenseFigures}>
                                <Text style={styles.expenseAmount}>{formatMoney(expense.amount, trip.currency)}</Text>
                                {mine !== undefined && (
                                    <Text style={styles.meta}>
                                        {mine > 0 ? `your share ${formatMoney(mine, trip.currency)}` : "not yours"}
                                    </Text>
                                )}
                            </View>
                        </Pressable>
                    );
                })}
            </View>

            <View style={styles.section}>
                <Text style={styles.kicker}>Share</Text>
                <ShareLink
                    create="Create a view-only link"
                    hint="Anyone with this link sees the names, expenses and balances here, and nothing else of yours."
                    token={trip.shareToken}
                    busy={update.isPending}
                    onToggle={(shared) => update.mutate({ id: trip.id, patch: { shared } })}
                />
                {!managed && <ShareLink
                    create="Create a link friends can edit"
                    hint="Anyone with this link can also join, add expenses, change the ones you didn't pay and record payments. Their expenses count in your spending straight away; payments to or from you wait for your confirmation."
                    token={trip.editToken}
                    busy={update.isPending}
                    onToggle={(editable) => update.mutate({ id: trip.id, patch: { editable } })}
                />}
            </View>

            {error && <Text style={styles.error}>{error.message}</Text>}

            {managed ? (
                <Text style={styles.hint}>
                    This comes from {trip.managedBy}, so expenses and payments are changed there. To edit it here, stop
                    tracking the trip in {trip.managedBy}.
                </Text>
            ) : confirming ? (
                <View style={styles.section}>
                    <Text style={styles.hint}>
                        Deleting {trip.name} removes its expenses and payments from your accounts and spending.
                    </Text>
                    <SheetActions>
                        <Button variant="secondary" label="Keep it" onPress={() => setConfirming(false)} style={styles.grow} />
                        <Button
                            variant="danger"
                            label="Delete"
                            disabled={removeTrip.isPending}
                            onPress={() =>
                                removeTrip.mutate(trip.id, {
                                    onSuccess: () => {
                                        show(`Deleted ${trip.name}`);
                                        onClose();
                                    },
                                })
                            }
                            style={styles.grow}
                        />
                    </SheetActions>
                </View>
            ) : (
                <SheetActions>
                    <Button variant="danger" label="Delete" onPress={() => setConfirming(true)} />
                    <Button
                        variant="secondary"
                        label={settled ? "Reopen" : "Mark settled"}
                        disabled={update.isPending}
                        onPress={() => update.mutate({ id: trip.id, patch: { settled: !settled } })}
                        style={styles.grow}
                    />
                    {!settled && <Button label="Add expense" onPress={() => setEditing("new")} style={styles.grow} />}
                </SheetActions>
            )}
        </Sheet>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        section: { gap: space[3] },
        grow: { flex: 1 },
        grow2: { flex: 2 },
        label: { fontFamily: fonts.regular, fontSize: 12, color: colors.quiet },
        kicker: {
            fontFamily: fonts.regular,
            fontSize: 11,
            letterSpacing: 1.2,
            textTransform: "uppercase",
            color: colors.muted,
        },
        person: { minWidth: 140, minHeight: 32, paddingVertical: 4, alignSelf: "flex-start" },
        date: { justifyContent: "center" },
        amount: { width: 84, minHeight: 32, paddingVertical: 4, textAlign: "right", fontSize: 13 },
        dateText: { fontFamily: fonts.regular, fontSize: 15, color: colors.text },
        line: { flexDirection: "row", alignItems: "center", gap: 10 },
        lineText: { flex: 1, minWidth: 0, fontFamily: fonts.regular, fontSize: 13, color: colors.text },
        lineValue: {
            fontFamily: fonts.regular,
            fontSize: 13,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
        quiet: { color: colors.quiet },
        meta: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted },
        link: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.accent },
        linkRow: { flexDirection: "row", gap: 18 },
        url: { fontFamily: fonts.regular, fontSize: 13, color: colors.text },
        hint: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 16, color: colors.muted },
        empty: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
        error: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.danger },
        expense: {
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 9,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.divider,
        },
        pressed: { opacity: 0.6 },
        expenseText: { flex: 1, minWidth: 0, gap: 2 },
        expenseName: { fontFamily: fonts.regular, fontSize: 14, color: colors.text },
        expenseFigures: { alignItems: "flex-end" },
        expenseAmount: {
            fontFamily: fonts.regular,
            fontSize: 14,
            color: colors.text,
            fontVariant: ["tabular-nums"],
        },
    });
