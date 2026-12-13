import {
    useAccounts,
    useAddHolding,
    useAddTag,
    useAddRecurring,
    useAddTransaction,
    useRates,
    useGroups,
    useImportHoldings,
    useImportScreenshot,
    useRenameTag,
    useSellHolding,
    useTags,
    useTransactions,
    useUpdateTransaction,
} from "@lofit/api";
import type { Screenshot } from "@lofit/api";
import {
    ASSET_TYPE_LABELS,
    ASSET_TYPES,
    CADENCE_LABELS,
    CADENCES,
    convertAt,
    currencySymbol,
    displayCurrency,
    euros,
    following,
    investingGroups,
    isCurrency,
    KIND_LABELS,
    tagsFor,
} from "@lofit/domain";
import type {
    Account,
    AssetType,
    BuyBasis,
    Cadence,
    Currency,
    HoldingDraft,
    ImportDraft,
    NewHolding,
    NewTransaction,
    QuoteRef,
    Transaction,
    TransactionKind,
} from "@lofit/domain";
import { currencyFormat, dayFormat, entryName, parsePositive, tagsFromHistory, tagUsage, topTags } from "@lofit/view";
import { Check, ImagePlus, TriangleAlert } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, useStyles, useTheme } from "../theme";
import { AmountInput } from "./AmountInput";
import { Button } from "./Button";
import { Chip, ChipRow, Segmented } from "./Choices";
import { CURRENCY_OPTIONS } from "./CurrencyPicker";
import { Field, makeFieldStyles } from "./Field";
import { pickDay } from "./RangePicker";
import { Dropdown, Select } from "./Select";
import { pickFile, ScreenshotImportView, skippedText } from "./ScreenshotImport";
import { Sheet, SheetActions } from "./Sheet";
import { StatementImport } from "./StatementImport";
import { useOnline } from "../connectivity";
import { today, toInstant } from "../days";
import { TripSheet } from "./TripSheet";
import { useGuest } from "../mode";
import { useToast } from "./Toast";

type EntryMode = TransactionKind | "holding";

const MODE_LABELS: Record<EntryMode, string> = { ...KIND_LABELS, holding: "Holding" };

const ALL_MODES = (["expense", "income", "transfer", "holding"] as const).map((value) => ({
    value,
    label: MODE_LABELS[value],
}));

const TRANSACTION_MODES = ALL_MODES.filter((option) => option.value !== "holding");


const DOUBLE_TAP_MS = 350;

const TAGS_SHOWN = 5;

const PAID_ELSEWHERE = "elsewhere";

function AccountPicker({
    label,
    accounts,
    value,
    onChange,
    extra = [],
}: {
    label: string;
    accounts: readonly Account[];
    value: string;
    onChange: (id: string) => void;
    extra?: readonly { value: string; label: string }[];
}) {
    return (
        <Select
            label={label}
            value={value}
            options={[...accounts.map((account) => ({ value: account.id, label: account.name })), ...extra]}
            onChange={onChange}
        />
    );
}

function RepeatsField({
    on,
    onToggle,
    cadence,
    onCadence,
    children,
}: {
    on: boolean;
    onToggle: () => void;
    cadence: Cadence;
    onCadence: (cadence: Cadence) => void;
    children?: ReactNode;
}) {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    return (
        <View style={styles.field}>
            <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={onToggle}
                hitSlop={6}
                style={styles.checkRow}
            >
                <View style={[styles.checkbox, on && styles.checkboxOn]}>
                    {on && <Check size={14} strokeWidth={2.5} color={colors.bg} />}
                </View>
                <Text style={styles.checkLabel}>Repeat</Text>
            </Pressable>
            {on && (
                <>
                    <ChipRow scroll>
                        {CADENCES.map((option) => (
                            <Chip
                                key={option}
                                label={CADENCE_LABELS[option]}
                                selected={cadence === option}
                                onPress={() => onCadence(option)}
                            />
                        ))}
                    </ChipRow>
                    {children}
                </>
            )}
        </View>
    );
}

function DateField({ label, day, onChange, max }: { label: string; day: string; onChange: (day: string) => void; max?: string }) {
    const styles = useStyles(makeStyles);
    const fieldStyles = useStyles(makeFieldStyles);
    return (
        <View style={styles.field}>
            <Text style={styles.label}>{label}</Text>
            <Pressable
                style={[fieldStyles.input, styles.date]}
                onPress={() => pickDay(day, onChange, max ? { max } : {})}
            >
                <Text style={styles.dateText}>{dayFormat.format(new Date(`${day}T00:00:00Z`))}</Text>
            </Pressable>
        </View>
    );
}

type Queue = {
    drafts: readonly ImportDraft[];
    skipped: number;
    statement: boolean;
    at: number;
    saved: number;
};

function entries(count: number): string {
    return count === 1 ? "1 entry" : `${count} entries`;
}

type Trades = {
    drafts: readonly HoldingDraft[];
    skipped: number;
    unmatched: number;
    at: number;
    saved: number;
};

function loggedOf(trades: Trades, saved: number): string {
    return `Logged ${saved} of ${trades.drafts.length === 1 ? "1 trade" : `${trades.drafts.length} trades`}`;
}

type Props = {
    entry?: Transaction | undefined;
    kind?: "expense" | "income" | undefined;
    onClose: () => void;
};

export function EntrySheet(props: Props) {
    const tripId = props.entry?.tripId;
    return tripId ? <TripSheet tripId={tripId} onClose={props.onClose} /> : <EntryForm {...props} />;
}

function EntryForm({ entry, kind, onClose }: Props) {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const fieldStyles = useStyles(makeFieldStyles);
    const { data: everyAccount } = useAccounts();
    const accounts = useMemo(() => everyAccount?.filter((account) => !account.tripId), [everyAccount]);
    const { data: history } = useTransactions();
    const { data: groups } = useGroups();
    const { data: tags } = useTags();
    const addEntry = useAddTransaction();
    const addRecurring = useAddRecurring();
    const addPosition = useAddHolding();
    const addNewTag = useAddTag();
    const rename = useRenameTag();
    const updateEntry = useUpdateTransaction();
    const show = useToast();
    const online = useOnline();
    const guest = useGuest();
    const reading = useImportScreenshot();
    const readingHoldings = useImportHoldings();
    const sell = useSellHolding();
    const [shot, setShot] = useState<Screenshot | null>(null);
    const [statement, setStatement] = useState<string | null>(null);
    const [forHoldings, setForHoldings] = useState(false);
    const [queue, setQueue] = useState<Queue | null>(null);
    const [trades, setTrades] = useState<Trades | null>(null);

    const [mode, setMode] = useState<EntryMode>(entry?.kind ?? kind ?? "expense");
    const typed = entry?.original ?? entry;
    const [amount, setAmount] = useState(typed ? (Math.abs(typed.amount) / 100).toFixed(2) : "");
    const [name, setName] = useState(entry?.name ?? "");
    const [tagIds, setTagIds] = useState<string[]>([...(entry?.tagIds ?? [])]);
    const [tagsTouched, setTagsTouched] = useState(false);
    const [allTags, setAllTags] = useState(false);
    const [newTag, setNewTag] = useState<string | undefined>(undefined);
    const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
    const lastTap = useRef<{ id: string; at: number } | null>(null);
    const [day, setDay] = useState(entry ? entry.occurredAt.slice(0, 10) : today());
    const [fromId, setFromId] = useState(entry?.accountId ?? "");
    const [toId, setToId] = useState(entry?.toAccountId ?? "");

    const [symbol, setSymbol] = useState("");
    const [assetType, setAssetType] = useState<AssetType>("stock");
    const [custodianId, setCustodianId] = useState("");
    const [payerId, setPayerId] = useState("");
    const [basis, setBasis] = useState<BuyBasis>("amount");
    const [quantity, setQuantity] = useState("");
    const [picked, setCurrency] = useState<Currency | null>(entry?.original?.currency ?? null);
    const [repeating, setRepeating] = useState(false);
    const [cadence, setCadence] = useState<Cadence>("monthly");
    const [received, setReceived] = useState(entry?.toAmount ? (entry.toAmount / 100).toFixed(2) : "");
    const [liveSymbol, setLiveSymbol] = useState("");
    const [ownTicker, setOwnTicker] = useState(false);

    const editing = entry !== undefined;
    const trade = trades?.drafts[trades.at];
    const selling = trade?.side === "sell";
    const isHolding = mode === "holding";
    const allAccounts = accounts ?? [];

    const mirrored = assetType === "crypto" ? "" : symbol.trim().toUpperCase();
    const ticker = ownTicker ? liveSymbol : mirrored;

    const investing = new Set(investingGroups(groups ?? []).map((group) => group.id));
    const brokerages = allAccounts.filter((account) => investing.has(account.groupId));
    const custodians =
        custodianId && !brokerages.some((account) => account.id === custodianId)
            ? [...brokerages, ...allAccounts.filter((account) => account.id === custodianId)]
            : brokerages;

    const from = fromId || allAccounts[0]?.id || "";
    const heldAt = custodianId || brokerages[0]?.id || "";
    const paidFrom = payerId === PAID_ELSEWHERE ? null : payerId || heldAt;
    const repeats = repeating ? cadence : null;
    const to = toId || allAccounts.find((account) => account.id !== from)?.id || "";

    const accountOf = (id: string) => allAccounts.find((account) => account.id === id);
    const booking = accountOf(isHolding ? heldAt : from)?.currency ?? displayCurrency();
    const currency = picked ?? booking;
    const destination = mode === "transfer" ? accountOf(to)?.currency : undefined;
    const crossing = destination !== undefined && destination !== booking;
    const rates = useRates(crossing && !guest);

    const fitting = isHolding ? [] : tagsFor(tags ?? [], mode);
    const chosenIds = tags || mode === "transfer" ? tagIds.filter((id) => fitting.some((tag) => tag.id === id)) : tagIds;
    const ranked = topTags(fitting, tagUsage(history ?? []), TAGS_SHOWN, chosenIds);
    const shownTags = allTags ? fitting : ranked.visible;

    function describe(next: string) {
        setName(next);
        if (editing || queue || trades || tagsTouched || mode === "holding" || mode === "transfer") return;
        setTagIds(tagsFromHistory(history ?? [], next, mode) ?? []);
    }

    const value = parsePositive(amount);
    const units = parsePositive(quantity);
    const receivedValue = parsePositive(received);
    const estimate =
        crossing && value && rates.data ? convertAt(rates.data, euros(value), currency, destination) : undefined;

    const blocked = isHolding
        ? !value || !units || !symbol.trim() || !heldAt || !day
        : !value || !from || (mode === "transfer" && (!to || to === from));

    const pending = (!queue && addEntry.isPending) || addPosition.isPending || updateEntry.isPending || sell.isPending;
    const needsConnection = isHolding && !online;

    const foreign = currency !== displayCurrency();

    function changeMode(next: EntryMode) {
        setMode(next);
        if (next === "holding" || !tags) return;
        const fits = tagsFor(tags, next);
        setTagIds((chosen) => chosen.filter((id) => fits.some((tag) => tag.id === id)));
    }

    function toggleTag(id: string) {
        setTagsTouched(true);
        setTagIds((chosen) => (chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]));
    }

    function tapTag(id: string, tagName: string, now: number) {
        toggleTag(id);
        if (lastTap.current?.id === id && now - lastTap.current.at < DOUBLE_TAP_MS) {
            lastTap.current = null;
            setRenaming({ id, name: tagName });
        } else {
            lastTap.current = { id, at: now };
        }
    }

    function finishRename() {
        if (!renaming) return;
        const wanted = renaming.name.trim();
        const original = (tags ?? []).find((tag) => tag.id === renaming.id)?.name;
        setRenaming(null);
        if (!wanted || wanted === original) return;

        rename.mutate({ id: renaming.id, name: wanted });
    }

    async function createTag() {
        const wanted = newTag?.trim();
        setNewTag(undefined);
        if (!wanted || (mode !== "expense" && mode !== "income")) return;

        const tag = await addNewTag.mutateAsync({ name: wanted, kind: mode });
        setTagsTouched(true);
        setTagIds((chosen) => (chosen.includes(tag.id) ? chosen : [...chosen, tag.id]));
    }

    function quoteFor(): QuoteRef | undefined {
        const wanted = ticker.trim();
        if (!wanted) return undefined;
        return assetType === "crypto"
            ? { source: "coingecko", id: wanted.toLowerCase() }
            : { source: "yahoo", symbol: wanted.toUpperCase() };
    }

    function saveHolding(price: number, count: number) {
        const shown = symbol.trim().toUpperCase();
        const quote = quoteFor();
        const holding: NewHolding = {
            symbol: shown,
            name: name.trim() || shown,
            type: assetType,
            accountId: heldAt,
            quantity: count,
            price: euros(price),
            currency,
            ...(quote ? { quote } : {}),
            heldSince: day,
            pricedAt: new Date().toISOString(),
            fromAccountId: paidFrom,
            ...(repeats ? { repeats: { cadence: repeats, basis } } : {}),
        };

        addPosition.mutate(holding, {
            onSuccess: () => {
                if (trades) {
                    advanceTrades(trades, trades.saved + 1);
                    return;
                }
                show(`Added ${ticker || shown}`);
                onClose();
            },
        });
    }

    function saveSale(price: number, count: number) {
        if (!trades || !trade?.holdingId) return;
        sell.mutate(
            { id: trade.holdingId, quantity: count, price: euros(price), day },
            { onSuccess: () => advanceTrades(trades, trades.saved + 1) },
        );
    }

    function saveTransaction(input: number) {
        const signed = mode === "income" ? euros(input) : euros(-input);
        const firstTag = (tags ?? []).find((tag) => tag.id === chosenIds[0])?.name;
        const title = entryName(name, mode as TransactionKind, firstTag, accountOf(from)?.name, accountOf(to)?.name);
        const transaction: NewTransaction = {
            name: title,
            kind: mode as TransactionKind,
            tagIds: chosenIds,
            accountId: from,
            amount: signed,
            occurredAt: toInstant(day),
            ...(mode === "transfer" ? { toAccountId: to } : {}),
            ...(crossing && receivedValue ? { toAmount: euros(receivedValue) } : {}),
            ...(foreign ? { currency } : {}),
        };

        if (entry) {
            updateEntry.mutate({ id: entry.id, draft: transaction });
            show(`Updated ${title}`);
        } else if (queue) {
            addEntry.mutate(transaction);
            advance(queue, queue.saved + 1);
            return;
        } else {
            addEntry.mutate(transaction);
            if (repeats) {
                addRecurring.mutate(
                    {
                        name: transaction.name,
                        kind: transaction.kind,
                        tagIds: transaction.tagIds,
                        accountId: transaction.accountId,
                        ...(transaction.toAccountId ? { toAccountId: transaction.toAccountId } : {}),
                        amount: transaction.amount,
                        ...(transaction.toAmount ? { toAmount: transaction.toAmount } : {}),
                        currency,
                        cadence: repeats,
                        anchor: day,
                    },
                    { onError: (error) => show(`Couldn't set up the repeat: ${error.message}`) },
                );
            }
            show(`Saved ${title}`);
        }
        onClose();
    }

    async function startImport() {
        try {
            const picked = await pickFile(guest);
            if (!picked) return;
            if ("unsupported" in picked || ("statement" in picked && isHolding)) {
                show(guest ? "Use a CSV or CAMT file" : isHolding ? "Use a PNG, JPEG or PDF" : "Use a PNG, JPEG, PDF or CSV");
                return;
            }
            if ("statement" in picked) {
                setStatement(picked.statement);
                return;
            }
            if ("tooLarge" in picked) {
                show("This file is too large");
                return;
            }
            read(picked.screenshot, isHolding);
        } catch {
            show("Couldn't open that file");
        }
    }

    function read(screenshot: Screenshot, holdings: boolean) {
        setShot(screenshot);
        setForHoldings(holdings);
        if (holdings) {
            readingHoldings.mutate(screenshot, {
                onSuccess: (result) => {
                    const first = result.drafts[0];
                    if (!first) return;
                    setTrades({
                        drafts: result.drafts,
                        skipped: result.skipped,
                        unmatched: result.unmatched,
                        at: 0,
                        saved: 0,
                    });
                    fillTrade(first);
                    setShot(null);
                },
            });
            return;
        }
        reading.mutate(screenshot, {
            onSuccess: (result) => {
                if (result.drafts.length === 0) return;
                const first = result.drafts[0]!;
                setQueue({
                    drafts: result.drafts,
                    skipped: result.skipped,
                    statement: screenshot.mediaType === "application/pdf",
                    at: 0,
                    saved: 0,
                });
                fill(first);
                setShot(null);
            },
        });
    }

    function fill(draft: ImportDraft) {
        const known = (id: string | undefined) => !!id && allAccounts.some((account) => account.id === id);
        const source = known(draft.accountId) ? draft.accountId! : from;
        setMode(draft.kind);
        setAmount((Math.abs(draft.amount) / 100).toFixed(2));
        setName(draft.name);
        setDay(draft.day);
        setFromId(source);
        setToId(known(draft.toAccountId) && draft.toAccountId !== source ? draft.toAccountId! : "");
        setCurrency(!guest && isCurrency(draft.currency) ? draft.currency : null);
        const fits = tagsFor(tags ?? [], draft.kind);
        setTagIds(draft.tagIds.filter((id) => fits.some((tag) => tag.id === id)));
        setNewTag(undefined);
        setRenaming(null);
    }

    function fillTrade(next: HoldingDraft) {
        setMode("holding");
        setSymbol(next.symbol);
        setName(next.name);
        setAssetType(next.type);
        setQuantity(String(next.quantity));
        setAmount((next.price / 100).toFixed(2));
        setCurrency(isCurrency(next.currency) ? next.currency : null);
        setDay(next.day);
        setCustodianId(next.accountId ?? "");
        setPayerId(PAID_ELSEWHERE);
        setOwnTicker(true);
        setLiveSymbol(next.quote ? (next.quote.source === "yahoo" ? next.quote.symbol : next.quote.id) : "");
        setRepeating(false);
    }

    function advanceTrades(current: Trades, saved: number) {
        const at = current.at + 1;
        const next = current.drafts[at];
        if (!next) {
            show(loggedOf(current, saved));
            onClose();
            return;
        }
        setTrades({ ...current, at, saved });
        fillTrade(next);
    }

    function advance(current: Queue, saved: number) {
        const at = current.at + 1;
        const next = current.drafts[at];
        if (!next) {
            show(`Added ${saved} of ${entries(current.drafts.length)}`);
            onClose();
            return;
        }
        setQueue({ ...current, at, saved });
        fill(next);
    }

    function close() {
        if (queue && queue.saved > 0) show(`Added ${queue.saved} of ${entries(queue.drafts.length)}`);
        if (trades && trades.saved > 0) show(loggedOf(trades, trades.saved));
        onClose();
    }

    function leaveImport() {
        reading.reset();
        readingHoldings.reset();
        setShot(null);
    }

    function save() {
        if (blocked || !value) return;
        if (isHolding) {
            if (units && selling) saveSale(value, units);
            else if (units) saveHolding(value, units);
            return;
        }
        saveTransaction(value);
    }

    if (statement !== null) {
        return (
            <Sheet title="From statement" onClose={onClose}>
                <StatementImport
                    text={statement}
                    accounts={allAccounts}
                    history={history ?? []}
                    tags={tags ?? []}
                    account={from}
                    onBack={() => setStatement(null)}
                    onSaved={(message) => {
                        show(message);
                        onClose();
                    }}
                />
            </Sheet>
        );
    }

    if (shot) {
        const statement = shot.mediaType === "application/pdf";
        return (
            <Sheet title={statement ? "From statement" : "From screenshot"} onClose={onClose}>
                <ScreenshotImportView
                    reading={forHoldings ? readingHoldings : reading}
                    statement={statement}
                    onBack={leaveImport}
                    onRetry={() => read(shot, forHoldings)}
                    onClose={onClose}
                />
            </Sheet>
        );
    }

    const draft = queue?.drafts[queue.at];

    return (
        <Sheet
            title={editing ? "Edit entry" : "Log an entry"}
            note={
                trades
                    ? [
                          `From screenshot · ${trades.at + 1} of ${trades.drafts.length}`,
                          ...(trades.at === 0 && trades.skipped > 0 ? [skippedText(trades.skipped)] : []),
                          ...(trades.at === 0 && trades.unmatched > 0
                              ? [`Left out ${trades.unmatched} ${trades.unmatched === 1 ? "sale" : "sales"} of holdings you don't have`]
                              : []),
                      ].join(" · ")
                    : queue
                    ? [
                          `${queue.statement ? "From statement" : "From screenshot"} · ${queue.at + 1} of ${queue.drafts.length}`,
                          ...(queue.at === 0 && queue.skipped > 0 ? [skippedText(queue.skipped)] : []),
                      ].join(" · ")
                    : isHolding
                      ? "Manual · price per unit"
                      : "Manual"
            }
            action={
                trades
                    ? { label: "Skip", onPress: () => advanceTrades(trades, trades.saved) }
                    : queue
                      ? { label: "Skip", onPress: () => advance(queue, queue.saved) }
                      : undefined
            }
            onClose={close}
        >
            {!trades && (
                <View style={styles.modeRow}>
                    <Segmented
                        options={editing || queue || guest ? TRANSACTION_MODES : ALL_MODES}
                        value={mode}
                        onChange={changeMode}
                    />
                    {!editing && !queue && (
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={guest ? "From a CSV statement" : "From screenshot, statement or CSV"}
                            hitSlop={8}
                            onPress={() => void startImport()}
                            style={styles.screenshot}
                        >
                            <ImagePlus size={18} color={colors.accent} />
                        </Pressable>
                    )}
                </View>
            )}

            <View style={styles.amountRow}>
                {!guest && selling && (
                    <View style={styles.currencySwitch}>
                        <Text style={styles.currencyText}>{currencySymbol(currency)}</Text>
                    </View>
                )}
                {!guest && !selling && (
                    <View style={styles.currencySwitch}>
                        <Text style={styles.currencyText}>{currencySymbol(currency)}</Text>
                        <Dropdown
                            value={currency}
                            options={CURRENCY_OPTIONS}
                            onChange={setCurrency}
                            accessibilityLabel={`In ${currency}, change currency`}
                            style={styles.hiddenPicker}
                        />
                    </View>
                )}
                <View style={styles.amountField}>
                    <AmountInput
                        label={isHolding ? "Price per unit" : "Amount"}
                        value={amount}
                        onChange={setAmount}
                        autoFocus={!editing}
                        prefix={guest ? currencySymbol() : ""}
                    />
                </View>
            </View>

            {currency !== booking && !isHolding && (
                <Text style={styles.total}>
                    Converted to {booking} at the rate on {day}
                </Text>
            )}

            {crossing && destination && (
                <Field
                    label={`Received in ${accountOf(to)?.name ?? "the other account"} (${currencySymbol(destination)})`}
                    value={received}
                    onChangeText={setReceived}
                    keyboardType="decimal-pad"
                    placeholder={estimate !== undefined ? (estimate / 100).toFixed(2) : "0.00"}
                    hint={`Leave it empty to use the rate on ${day}.`}
                />
            )}

            {draft?.currency && !isCurrency(draft.currency) && (
                <View style={styles.warning}>
                    <TriangleAlert size={13} color={colors.danger} />
                    <Text style={styles.warningText}>
                        Shown in {draft.currency} on the {queue?.statement ? "statement" : "screenshot"} — check the
                        amount
                    </Text>
                </View>
            )}

            {trade && !isCurrency(trade.currency) && (
                <View style={styles.warning}>
                    <TriangleAlert size={13} color={colors.danger} />
                    <Text style={styles.warningText}>Shown in {trade.currency} on the screenshot — check the price</Text>
                </View>
            )}

            {trade?.tried && !ticker.trim() && (
                <View style={styles.warning}>
                    <TriangleAlert size={13} color={colors.danger} />
                    <Text style={styles.warningText}>
                        No live price found for {trade.tried} — add the live price symbol, or keep the price you typed
                    </Text>
                </View>
            )}

            {selling ? null : isHolding ? (
                <ChipRow>
                    {ASSET_TYPES.map((key) => (
                        <Chip
                            key={key}
                            label={ASSET_TYPE_LABELS[key]}
                            selected={assetType === key}
                            onPress={() => setAssetType(key)}
                        />
                    ))}
                </ChipRow>
            ) : mode === "transfer" ? null : (
                <ChipRow>
                    {shownTags.map((tag) => {
                        const chosen = chosenIds.indexOf(tag.id);
                        if (renaming?.id === tag.id) {
                            return (
                                <TextInput
                                    key={tag.id}
                                    style={[fieldStyles.input, styles.inlineInput]}
                                    autoFocus
                                    selectTextOnFocus
                                    accessibilityLabel={`Rename ${tag.name}`}
                                    value={renaming.name}
                                    onChangeText={(text) => setRenaming({ id: tag.id, name: text })}
                                    onSubmitEditing={finishRename}
                                    onBlur={finishRename}
                                    autoComplete="off"
                                />
                            );
                        }
                        return (
                            <Chip
                                key={tag.id}
                                label={tag.name}
                                selected={chosen > 0}
                                strong={chosen === 0}
                                onPress={(event) => tapTag(tag.id, tag.name, event.nativeEvent.timestamp)}
                            />
                        );
                    })}
                    {!allTags && ranked.hidden > 0 && (
                        <Chip label={`More (${ranked.hidden})`} onPress={() => setAllTags(true)} />
                    )}
                    {newTag === undefined ? (
                        <Chip label="+ New tag" onPress={() => setNewTag("")} />
                    ) : (
                        <TextInput
                            style={[fieldStyles.input, styles.inlineInput]}
                            autoFocus
                            placeholder="New tag"
                            value={newTag}
                            onChangeText={setNewTag}
                            onSubmitEditing={() => void createTag()}
                            onBlur={() => void createTag()}
                            autoComplete="off"
                        />
                    )}
                </ChipRow>
            )}

            {isHolding ? (
                <>
                    <View style={styles.pair}>
                        <View style={styles.half}>
                            <Field
                                label="Symbol"
                                placeholder="VWRL"
                                autoCapitalize="characters"
                                autoCorrect={false}
                                editable={!selling}
                                value={symbol}
                                onChangeText={setSymbol}
                            />
                        </View>
                        <View style={styles.half}>
                            <Field
                                label="Quantity"
                                placeholder="10"
                                keyboardType="decimal-pad"
                                value={quantity}
                                onChangeText={setQuantity}
                            />
                        </View>
                    </View>
                    {!selling && (
                        <>
                            <Field label="Name" placeholder="Vanguard FTSE All-World" value={name} onChangeText={setName} />
                            <Field
                                label="Live price symbol"
                                placeholder={assetType === "crypto" ? "bitcoin" : "GOOGL"}
                                autoCapitalize={assetType === "crypto" ? "none" : "characters"}
                                autoCorrect={false}
                                value={ticker}
                                onChangeText={(text) => {
                                    setOwnTicker(true);
                                    setLiveSymbol(text);
                                }}
                                hint={
                                    assetType === "crypto"
                                        ? "CoinGecko id · empty keeps the price you typed"
                                        : "NASDAQ and NYSE need no suffix · European listings do, e.g. VWRL.AS"
                                }
                            />
                            <View style={styles.pair}>
                                <View style={styles.half}>
                                    <AccountPicker label="Held at" accounts={custodians} value={heldAt} onChange={setCustodianId} />
                                </View>
                                <View style={styles.half}>
                                    <AccountPicker
                                        label="Paid from"
                                        accounts={allAccounts}
                                        value={paidFrom ?? PAID_ELSEWHERE}
                                        onChange={setPayerId}
                                        extra={[{ value: PAID_ELSEWHERE, label: "Other" }]}
                                    />
                                </View>
                            </View>
                            {paidFrom === null && (
                                <Text style={styles.total}>Paid outside your accounts, nothing is deducted.</Text>
                            )}
                        </>
                    )}
                    <DateField label={selling ? "Sold on" : "Bought on"} day={day} onChange={setDay} max={today()} />
                    {value && units ? (
                        <Text style={styles.total}>
                            {selling ? "Sale value" : "Position value"} {currencyFormat(currency).format(value * units)}
                        </Text>
                    ) : null}
                    {selling && (
                        <Text style={styles.total}>
                            The money goes to {accountOf(heldAt)?.name ?? "the account it's held at"}.
                        </Text>
                    )}
                    {!trades && (
                        <RepeatsField on={repeating} onToggle={() => setRepeating(!repeating)} cadence={cadence} onCadence={setCadence}>
                            {repeats && (
                                <>
                                    <Segmented
                                        options={[
                                            { value: "amount", label: "Same amount" },
                                            { value: "units", label: "Same units" },
                                        ]}
                                        value={basis}
                                        onChange={setBasis}
                                    />
                                    <Text style={styles.total}>
                                        Buys {basis === "units" ? `${units ?? 0} units` : "this amount"} again from{" "}
                                        {following(day, repeats)} at that day&apos;s price. Manage it in Settings.
                                    </Text>
                                </>
                            )}
                        </RepeatsField>
                    )}
                </>
            ) : (
                <>
                    <Field
                        label="Description"
                        placeholder="Optional, e.g. Albert Heijn"
                        value={name}
                        onChangeText={describe}
                    />
                    {mode === "transfer" ? (
                        <>
                            <View style={styles.pair}>
                                <View style={styles.half}>
                                    <AccountPicker label="From" accounts={allAccounts} value={from} onChange={setFromId} />
                                </View>
                                <View style={styles.half}>
                                    <AccountPicker
                                        label="To"
                                        accounts={allAccounts.filter((account) => account.id !== from)}
                                        value={to}
                                        onChange={setToId}
                                    />
                                </View>
                            </View>
                            <DateField label="Date" day={day} onChange={setDay} />
                        </>
                    ) : (
                        <View style={styles.pair}>
                            <View style={styles.half}>
                                <AccountPicker label="Account" accounts={allAccounts} value={from} onChange={setFromId} />
                            </View>
                            <View style={styles.half}>
                                <DateField label="Date" day={day} onChange={setDay} />
                            </View>
                        </View>
                    )}
                    {!editing && !queue && (
                        <RepeatsField on={repeating} onToggle={() => setRepeating(!repeating)} cadence={cadence} onCadence={setCadence}>
                            {repeats && (
                                <Text style={styles.total}>
                                    Logged automatically from {following(day, repeats)}. Manage it in Settings.
                                </Text>
                            )}
                            </RepeatsField>
                    )}
                </>
            )}

            <SheetActions>
                <Button variant="secondary" label="Cancel" onPress={close} style={{ flex: 1 }} />
                <Button
                    label={
                        needsConnection
                            ? "Holdings need a connection"
                            : selling
                              ? "Record sale"
                              : isHolding
                              ? "Add holding"
                              : value
                                ? "Save entry"
                                : "Enter an amount"
                    }
                    disabled={blocked || pending || needsConnection}
                    onPress={save}
                    style={{ flex: 2 }}
                />
            </SheetActions>
        </Sheet>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        field: { gap: 5 },
        modeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
        screenshot: {
            padding: 7,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: colors.divider,
        },
        label: { fontFamily: fonts.regular, fontSize: 12, color: colors.quiet },
        date: { justifyContent: "center" },
        dateText: { fontFamily: fonts.regular, fontSize: 15, color: colors.text },
        amountRow: { flexDirection: "row", alignItems: "center", gap: 8 },
        amountField: { flex: 1 },
        currencySwitch: {
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.divider,
        },
        hiddenPicker: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, opacity: 0 },
        currencyText: { fontFamily: fonts.medium, fontSize: 24, color: colors.accent },
        inlineInput: { minWidth: 120, minHeight: 32, paddingVertical: 4 },
        pair: { flexDirection: "row", gap: 10 },
        half: { flex: 1 },
        warning: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: -8 },
        warningText: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 12, color: colors.danger },
        total: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, fontVariant: ["tabular-nums"] },
        checkRow: { flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "flex-start", paddingVertical: 4 },
        checkbox: {
            width: 20,
            height: 20,
            borderRadius: 5,
            borderWidth: 1.5,
            borderColor: colors.quiet,
            alignItems: "center",
            justifyContent: "center",
        },
        checkboxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
        checkLabel: { fontFamily: fonts.regular, fontSize: 14, color: colors.text },
    });
