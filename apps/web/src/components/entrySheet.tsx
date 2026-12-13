import {
    useAccounts,
    useGroups,
    useAddHolding,
    useAddTag,
    useAddRecurring,
    useAddTransaction,
    useImportHoldings,
    useImportScreenshot,
    useRates,
    useRenameTag,
    useSellHolding,
    useTags,
    useTransactions,
    useUpdateTransaction,
} from "@lofit/api";
import {
    ASSET_TYPE_LABELS,
    ASSET_TYPES,
    CURRENCIES,
    CADENCE_LABELS,
    CADENCES,
    convertAt,
    currencyLabel,
    following,
    currencySymbol,
    displayCurrency,
    euros,
    investingGroups,
    isCurrency,
    isStatementFile,
    KIND_LABELS,
    tagsFor,
} from "@lofit/domain";
import type {
    AssetType,
    BuyBasis,
    Cadence,
    Currency,
    HoldingDraft,
    HoldingImport,
    ImportDraft,
    QuoteRef,
    NewHolding,
    NewTransaction,
    ScreenshotImport as Found,
    Transaction,
    TransactionKind,
} from "@lofit/domain";
import { currencyFormat, entryName, parsePositive, tagsFromHistory, tagUsage, topTags } from "@lofit/view";
import { ImagePlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../toast";
import { ScreenshotImport } from "./screenshotImport";
import { StatementImport } from "./statementImport";
import { Sheet } from "./sheet";
import { TripSheet } from "./tripSheet";

type EntryMode = TransactionKind | "holding";

const MODES: readonly EntryMode[] = ["expense", "income", "transfer", "holding"];

const TRANSACTION_MODES: readonly EntryMode[] = ["expense", "income", "transfer"];

const MODE_LABELS: Record<EntryMode, string> = { ...KIND_LABELS, holding: "Holding" };


function money(currency: string, amount: number): string {
    return currencyFormat(currency).format(amount);
}

function today(): string {
    return new Date().toISOString().slice(0, 10);
}

function toInstant(day: string): string {
    return `${day}T${new Date().toISOString().slice(11)}`;
}

type Queue = {
    drafts: readonly ImportDraft[];
    at: number;
    added: number;
    skipped: number;
    source: string;
    account: string;
};

function addedOf(queue: Queue): string {
    return `Added ${queue.added} of ${queue.drafts.length} entries`;
}

type Trades = {
    drafts: readonly HoldingDraft[];
    at: number;
    added: number;
    skipped: number;
    unmatched: number;
};

function loggedOf(trades: Trades): string {
    return `Logged ${trades.added} of ${trades.drafts.length} trades`;
}

type Props = {
    entry?: Transaction;
    onClose: () => void;
    onSaved: (message: string) => void;
};

const DOUBLE_TAP_MS = 350;

const TAGS_SHOWN = 5;

const PAID_ELSEWHERE = "elsewhere";

export function EntrySheet(props: Props) {
    const tripId = props.entry?.tripId;
    return tripId ? <TripSheet tripId={tripId} onClose={props.onClose} /> : <EntryForm {...props} />;
}

function EntryForm({ entry, onClose, onSaved }: Props) {
    const { data: everyAccount } = useAccounts();
    const accounts = useMemo(() => everyAccount?.filter((account) => !account.tripId), [everyAccount]);
    const { data: history } = useTransactions();
    const { data: groups } = useGroups();
    const { data: tags } = useTags();
    const addEntry = useAddTransaction();
    const addPosition = useAddHolding();
    const addNewTag = useAddTag();
    const rename = useRenameTag();
    const show = useToast();
    const updateEntry = useUpdateTransaction();
    const addRecurring = useAddRecurring();
    const sell = useSellHolding();
    const { mutateAsync: readEntries } = useImportScreenshot();
    const { mutateAsync: readHoldings } = useImportHoldings();

    const [mode, setMode] = useState<EntryMode>(entry?.kind ?? "expense");
    const typed = entry?.original ?? entry;
    const [amount, setAmount] = useState(typed ? (Math.abs(typed.amount) / 100).toFixed(2) : "");
    const [name, setName] = useState(entry?.name ?? "");
    const [tagIds, setTagIds] = useState<string[]>([...(entry?.tagIds ?? [])]);
    const [tagsTouched, setTagsTouched] = useState(false);
    const [allTags, setAllTags] = useState(false);
    const [newTag, setNewTag] = useState<string | undefined>(undefined);
    const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
    const lastTap = useRef<{ id: string; at: number } | null>(null);
    const [day, setDay] = useState(entry ? entry.occurredAt.slice(0, 10) : today);
    const [fromId, setFromId] = useState(entry?.accountId ?? "");
    const [toId, setToId] = useState(entry?.toAccountId ?? "");

    const [symbol, setSymbol] = useState("");
    const [assetType, setAssetType] = useState<AssetType>("stock");
    const [custodianId, setCustodianId] = useState("");
    const [payerId, setPayerId] = useState("");
    const [basis, setBasis] = useState<BuyBasis>("amount");
    const [quantity, setQuantity] = useState("");
    const [picked, setCurrency] = useState<Currency | null>(entry?.original?.currency ?? null);
    const [repeats, setRepeats] = useState<Cadence | "">("");
    const [received, setReceived] = useState(entry?.toAmount ? (entry.toAmount / 100).toFixed(2) : "");
    const [liveSymbol, setLiveSymbol] = useState("");
    const [ownTicker, setOwnTicker] = useState(false);
    const [screenshot, setScreenshot] = useState<File | null>(null);
    const [forHoldings, setForHoldings] = useState(false);
    const [queue, setQueue] = useState<Queue | null>(null);
    const [trades, setTrades] = useState<Trades | null>(null);
    const picker = useRef<HTMLInputElement>(null);

    const editing = entry !== undefined;
    const draft = queue?.drafts[queue.at];
    const trade = trades?.drafts[trades.at];
    const selling = trade?.side === "sell";
    const importing = queue !== null || trades !== null;
    const isHolding = mode === "holding";
    const fitting = isHolding ? [] : tagsFor(tags ?? [], mode);
    const chosenIds = tagIds.filter((id) => fitting.some((tag) => tag.id === id));
    const usage = tagUsage(history ?? []);
    const ranked = topTags(fitting, usage, TAGS_SHOWN, chosenIds);
    const shownTags = allTags ? fitting : ranked.visible;

    function describe(next: string) {
        setName(next);
        if (editing || importing || tagsTouched || mode === "holding" || mode === "transfer") return;
        setTagIds(tagsFromHistory(history ?? [], next, mode) ?? []);
    }

    const mirrored = assetType === "crypto" ? "" : symbol.trim().toUpperCase();
    const ticker = ownTicker ? liveSymbol : mirrored;

    const investing = new Set(investingGroups(groups ?? []).map((group) => group.id));
    const brokerages = (accounts ?? []).filter((account) => investing.has(account.groupId));
    const custodians =
        custodianId && !brokerages.some((account) => account.id === custodianId)
            ? [...brokerages, ...(accounts ?? []).filter((account) => account.id === custodianId)]
            : brokerages;

    const from = fromId || accounts?.[0]?.id || "";
    const heldAt = custodianId || brokerages[0]?.id || "";
    const paidFrom = payerId === PAID_ELSEWHERE ? null : payerId || heldAt;
    const to = toId || accounts?.find((account) => account.id !== from)?.id || "";

    const accountOf = (id: string) => accounts?.find((account) => account.id === id);
    const booking = accountOf(isHolding ? heldAt : from)?.currency ?? displayCurrency();
    const currency = picked ?? booking;
    const destination = mode === "transfer" ? accountOf(to)?.currency : undefined;
    const crossing = destination !== undefined && destination !== booking;
    const rates = useRates(crossing);

    const value = parsePositive(amount);
    const units = parsePositive(quantity);
    const receivedValue = parsePositive(received);
    const estimate =
        crossing && value && rates.data ? convertAt(rates.data, euros(value), currency, destination) : undefined;

    const blocked = isHolding
        ? !value || !units || !symbol.trim() || !heldAt || !day
        : !value || !from || (mode === "transfer" && (!to || to === from));

    const pending = addEntry.isPending || addPosition.isPending || updateEntry.isPending || sell.isPending;

    const pick = useCallback(
        (file: File) => {
            setForHoldings(mode === "holding");
            setScreenshot(file);
        },
        [mode],
    );

    useEffect(() => {
        if (editing || screenshot || importing) return;

        function paste(event: ClipboardEvent) {
            const image = [...(event.clipboardData?.files ?? [])].find((file) =>
                file.type.startsWith("image/"),
            );
            if (!image) return;
            event.preventDefault();
            pick(image);
        }

        document.addEventListener("paste", paste);
        return () => document.removeEventListener("paste", paste);
    }, [editing, screenshot, importing, pick]);

    const fill = useCallback((next: ImportDraft, account: string) => {
        setMode(next.kind);
        setAmount((Math.abs(next.amount) / 100).toFixed(2));
        setName(next.name);
        setTagIds(next.kind === "transfer" ? [] : [...next.tagIds]);
        setDay(next.day);
        setFromId(next.accountId ?? account);
        setToId(next.toAccountId ?? "");
        setCurrency(isCurrency(next.currency) ? next.currency : null);
        setNewTag(undefined);
        setRenaming(null);
    }, []);

    const begin = useCallback(
        (found: Found) => {
            if (!screenshot) return;
            const first = found.drafts[0];
            if (!first) return;
            setQueue({
                drafts: found.drafts,
                at: 0,
                added: 0,
                skipped: found.skipped,
                source: screenshot.type === "application/pdf" ? "statement" : "screenshot",
                account: from,
            });
            fill(first, from);
            setScreenshot(null);
        },
        [screenshot, from, fill],
    );

    const fillTrade = useCallback((next: HoldingDraft) => {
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
        setRepeats("");
    }, []);

    const beginTrades = useCallback(
        (found: HoldingImport) => {
            const first = found.drafts[0];
            if (!first) return;
            setTrades({ drafts: found.drafts, at: 0, added: 0, skipped: found.skipped, unmatched: found.unmatched });
            fillTrade(first);
            setScreenshot(null);
        },
        [fillTrade],
    );

    function advanceTrades(added: number) {
        if (!trades) return;
        const at = trades.at + 1;
        const next = trades.drafts[at];
        if (!next) {
            onSaved(loggedOf({ ...trades, added }));
            onClose();
            return;
        }
        setTrades({ ...trades, at, added });
        fillTrade(next);
    }

    function advance(added: number) {
        if (!queue) return;
        const at = queue.at + 1;
        const next = queue.drafts[at];
        if (!next) {
            onSaved(addedOf({ ...queue, added }));
            onClose();
            return;
        }
        setQueue({ ...queue, at, added });
        fill(next, queue.account);
    }

    function close() {
        if (queue && queue.added > 0) onSaved(addedOf(queue));
        if (trades && trades.added > 0) onSaved(loggedOf(trades));
        onClose();
    }

    function switchMode(next: EntryMode) {
        setMode(next);
        if (next === "holding") return;
        const allowed = tagsFor(tags ?? [], next);
        setTagIds((chosen) => chosen.filter((id) => allowed.some((tag) => tag.id === id)));
    }

    function toggleTag(id: string) {
        setTagsTouched(true);
        setTagIds((chosen) =>
            chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id],
        );
    }

    function tapTag(id: string, name: string, now: number) {
        toggleTag(id);

        if (lastTap.current?.id === id && now - lastTap.current.at < DOUBLE_TAP_MS) {
            lastTap.current = null;
            setRenaming({ id, name });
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

        rename.mutate(
            { id: renaming.id, name: wanted },
            { onError: (error) => show(error.message.replace(/^API \d+: /, "")) },
        );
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
                    advanceTrades(trades.added + 1);
                    return;
                }
                onSaved(`Added ${ticker}`);
                onClose();
            },
        });
    }

    function saveSale(price: number, count: number) {
        if (!trade?.holdingId) return;
        sell.mutate(
            { id: trade.holdingId, quantity: count, price: euros(price), day },
            { onSuccess: () => advanceTrades((trades?.added ?? 0) + 1) },
        );
    }

    function saveTransaction(input: number) {
        const signed = mode === "income" ? euros(input) : euros(-input);
        const firstTag = (tags ?? []).find((tag) => tag.id === chosenIds[0])?.name;
        const nameOf = (id: string) => accounts?.find((account) => account.id === id)?.name;
        const title = entryName(name, mode as TransactionKind, firstTag, nameOf(from), nameOf(to));
        const transaction: NewTransaction = {
            name: title,
            kind: mode as TransactionKind,
            tagIds: chosenIds,
            accountId: from,
            amount: signed,
            occurredAt: toInstant(day),
            ...(mode === "transfer" ? { toAccountId: to } : {}),
            ...(crossing && receivedValue ? { toAmount: euros(receivedValue) } : {}),
            ...(currency !== displayCurrency() ? { currency } : {}),
        };

        if (entry) {
            updateEntry.mutate(
                { id: entry.id, draft: transaction },
                {
                    onSuccess: () => {
                        onSaved(`Updated ${title}`);
                        onClose();
                    },
                },
            );
            return;
        }

        addEntry.mutate(transaction, {
            onSuccess: () => {
                if (repeats && !queue) {
                    addRecurring.mutate({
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
                    });
                }
                if (queue) {
                    advance(queue.added + 1);
                    return;
                }
                onSaved(`Saved ${title}`);
                onClose();
            },
        });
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

    if (screenshot && isStatementFile(screenshot.name, screenshot.type)) {
        return (
            <Sheet label="From statement" onClose={onClose}>
                <StatementImport
                    file={screenshot}
                    accounts={accounts ?? []}
                    history={history ?? []}
                    tags={tags ?? []}
                    account={from}
                    onBack={() => setScreenshot(null)}
                    onSaved={(message) => {
                        onSaved(message);
                        onClose();
                    }}
                />
            </Sheet>
        );
    }

    if (screenshot) {
        return (
            <Sheet label={screenshot.type === "application/pdf" ? "From statement" : "From screenshot"} onClose={onClose}>
                {forHoldings ? (
                    <ScreenshotImport
                        file={screenshot}
                        read={readHoldings}
                        what="holdings or trades"
                        onBack={() => setScreenshot(null)}
                        onClose={onClose}
                        onFound={beginTrades}
                    />
                ) : (
                    <ScreenshotImport
                        file={screenshot}
                        read={readEntries}
                        onBack={() => setScreenshot(null)}
                        onClose={onClose}
                        onFound={begin}
                    />
                )}
            </Sheet>
        );
    }

    return (
        <Sheet label={editing ? "Edit entry" : "Log an entry"} onClose={close}>
            <div className={`sheet-head ${importing ? "import-head" : ""}`}>
                <h4 className="sheet-title">{editing ? "Edit entry" : "Log an entry"}</h4>
                {trades ? (
                    <>
                        <span className="sheet-note">
                            From screenshot · {trades.at + 1} of {trades.drafts.length}
                        </span>
                        <button
                            className="btn btn-ghost sheet-import"
                            disabled={pending}
                            onClick={() => advanceTrades(trades.added)}
                        >
                            Skip
                        </button>
                        {trades.at === 0 && trades.skipped > 0 && (
                            <span className="sheet-note import-skipped">
                                Skipped {trades.skipped} already logged
                            </span>
                        )}
                        {trades.at === 0 && trades.unmatched > 0 && (
                            <span className="sheet-note import-skipped">
                                Left out {trades.unmatched} {trades.unmatched === 1 ? "sale" : "sales"} of holdings you
                                don't have
                            </span>
                        )}
                    </>
                ) : queue ? (
                    <>
                        <span className="sheet-note">
                            From {queue.source} · {queue.at + 1} of {queue.drafts.length}
                        </span>
                        <button
                            className="btn btn-ghost sheet-import"
                            disabled={pending}
                            onClick={() => advance(queue.added)}
                        >
                            Skip
                        </button>
                        {queue.at === 0 && queue.skipped > 0 && (
                            <span className="sheet-note import-skipped">
                                Skipped {queue.skipped} already logged
                            </span>
                        )}
                    </>
                ) : editing ? (
                    <span className="sheet-note">Manual</span>
                ) : (
                    <button
                        className="btn btn-ghost sheet-import"
                        title="Or paste an image"
                        onClick={() => picker.current?.click()}
                    >
                        <ImagePlus size={15} strokeWidth={1.5} aria-hidden />
                        {isHolding ? "From screenshot" : "From screenshot, statement or CSV"}
                    </button>
                )}
                <input
                    ref={picker}
                    type="file"
                    accept="image/*,application/pdf,.csv,.tsv,.xml,text/csv"
                    hidden
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) pick(file);
                    }}
                />
            </div>

            <div className="seg sheet-kinds" hidden={trades !== null}>
                {(editing || queue ? TRANSACTION_MODES : MODES).map((option) => (
                    <label key={option} className="seg-opt">
                        <input
                            type="radio"
                            name="entry-mode"
                            checked={mode === option}
                            onChange={() => switchMode(option)}
                        />
                        {MODE_LABELS[option]}
                    </label>
                ))}
            </div>

            <div className="sheet-amount">
                <label className="sheet-currency switchable">
                    {currencySymbol(currency)}
                    <select
                        aria-label="Currency"
                        disabled={selling}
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
                    aria-label={isHolding ? "Price per unit" : "Amount"}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                />
            </div>

            {isHolding && <span className="sheet-fx">Price per unit</span>}

            {currency !== booking && !isHolding && (
                <span className="sheet-fx">
                    Converted to {booking} at the rate on {day}
                </span>
            )}

            {crossing && destination && (
                <label className="field sheet-received">
                    <span>Received in {accountOf(to)?.name}</span>
                    <span className="sheet-received-input">
                        <span className="sheet-received-symbol">{currencySymbol(destination)}</span>
                        <input
                            autoComplete="off"
                            className="input"
                            inputMode="decimal"
                            placeholder={estimate !== undefined ? (estimate / 100).toFixed(2) : "0.00"}
                            value={received}
                            onChange={(event) => setReceived(event.target.value)}
                        />
                    </span>
                    <span className="gate-hint">Leave it empty to use the rate on {day}.</span>
                </label>
            )}

            {draft?.currency && !isCurrency(draft.currency) && (
                <span className="import-warning">
                    Shown in {draft.currency} on the {queue?.source} — check the amount
                </span>
            )}

            {trade && !isCurrency(trade.currency) && (
                <span className="import-warning">Shown in {trade.currency} on the screenshot — check the price</span>
            )}

            {trade?.tried && !ticker.trim() && (
                <span className="import-warning">
                    No live price found for {trade.tried} — add the live price symbol, or keep the price you typed
                </span>
            )}

            {selling ? null : isHolding ? (
                <div className="sheet-chips">
                    {ASSET_TYPES.map((key) => (
                        <button
                            key={key}
                            className={`tag sheet-chip ${assetType === key ? "selected" : ""}`}
                            onClick={() => setAssetType(key)}
                        >
                            {ASSET_TYPE_LABELS[key]}
                        </button>
                    ))}
                </div>
            ) : mode === "transfer" ? null : (
                <div className="sheet-tags">
                    <div className="sheet-chips">
                        {shownTags.map((tag) => {
                            const chosen = chosenIds.indexOf(tag.id);
                            if (renaming?.id === tag.id) {
                                return (
                                    <input
                                        autoComplete="off"
                                        key={tag.id}
                                        className="input sheet-new-tag"
                                        autoFocus
                                        aria-label={`Rename ${tag.name}`}
                                        value={renaming.name}
                                        onFocus={(event) => event.currentTarget.select()}
                                        onChange={(event) =>
                                            setRenaming({ id: tag.id, name: event.target.value })
                                        }
                                        onBlur={(event) => {
                                            if (!event.currentTarget.dataset.cancelled)
                                                finishRename();
                                        }}
                                        onKeyDown={(event) => {
                                            if (event.key === "Enter") {
                                                event.preventDefault();
                                                finishRename();
                                            }
                                            if (event.key === "Escape") {
                                                event.currentTarget.dataset.cancelled = "true";
                                                setRenaming(null);
                                            }
                                        }}
                                    />
                                );
                            }
                            return (
                                <button
                                    key={tag.id}
                                    className={`tag sheet-chip ${chosen === 0 ? "selected owner" : chosen > 0 ? "selected" : ""}`}
                                    onClick={(event) => tapTag(tag.id, tag.name, event.timeStamp)}
                                >
                                    {tag.name}
                                </button>
                            );
                        })}
                        {!allTags && ranked.hidden > 0 && (
                            <button className="tag sheet-chip" onClick={() => setAllTags(true)}>
                                More ({ranked.hidden})
                            </button>
                        )}
                        {newTag === undefined ? (
                            <button className="tag sheet-chip" onClick={() => setNewTag("")}>
                                + New tag
                            </button>
                        ) : (
                            <input
                                autoComplete="off"
                                className="input sheet-new-tag"
                                autoFocus
                                placeholder="New tag"
                                value={newTag}
                                onChange={(event) => setNewTag(event.target.value)}
                                onBlur={createTag}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                        event.preventDefault();
                                        void createTag();
                                    }
                                    if (event.key === "Escape") setNewTag(undefined);
                                }}
                            />
                        )}
                    </div>
                </div>
            )}

            <div className="sheet-fields">
                {isHolding ? (
                    <>
                        <div className="sheet-pair">
                            <label className="field">
                                <span>Symbol</span>
                                <input
                                    autoComplete="off"
                                    className="input sheet-symbol"
                                    placeholder="VWRL"
                                    disabled={selling}
                                    value={symbol}
                                    onChange={(event) => setSymbol(event.target.value)}
                                />
                            </label>
                            <label className="field">
                                <span>Quantity</span>
                                <input
                                    autoComplete="off"
                                    className="input"
                                    inputMode="decimal"
                                    placeholder="10"
                                    value={quantity}
                                    onChange={(event) => setQuantity(event.target.value)}
                                />
                            </label>
                        </div>

                        {!selling && (
                            <>
                                <label className="field">
                                    <span>Name</span>
                                    <input
                                        autoComplete="off"
                                        className="input"
                                        placeholder="Vanguard FTSE All-World"
                                        value={name}
                                        onChange={(event) => setName(event.target.value)}
                                    />
                                </label>

                                <label className="field">
                                    <span>Live price symbol</span>
                                    <input
                                        autoComplete="off"
                                        className="input sheet-symbol"
                                        placeholder={assetType === "crypto" ? "bitcoin" : "GOOGL"}
                                        value={ticker}
                                        onChange={(event) => {
                                            setOwnTicker(true);
                                            setLiveSymbol(event.target.value);
                                        }}
                                    />
                                    <span className="sheet-hint">
                                        {assetType === "crypto"
                                            ? "CoinGecko id · empty keeps the price you typed"
                                            : "NASDAQ and NYSE need no suffix · European listings do, e.g. VWRL.AS"}
                                    </span>
                                </label>

                                <div className="sheet-pair">
                                    <label className="field">
                                        <span>Held at</span>
                                        <select
                                            className="input"
                                            value={heldAt}
                                            onChange={(event) => setCustodianId(event.target.value)}
                                        >
                                            {custodians.map((account) => (
                                                <option key={account.id} value={account.id}>
                                                    {account.name}
                                                </option>
                                            ))}
                                        </select>
                                    </label>

                                    <label className="field">
                                        <span>Paid from</span>
                                        <select
                                            className="input"
                                            value={paidFrom ?? PAID_ELSEWHERE}
                                            onChange={(event) => setPayerId(event.target.value)}
                                        >
                                            {accounts?.map((account) => (
                                                <option key={account.id} value={account.id}>
                                                    {account.name}
                                                </option>
                                            ))}
                                            <option value={PAID_ELSEWHERE}>Other</option>
                                        </select>
                                    </label>
                                </div>
                                {paidFrom === null && (
                                    <span className="gate-hint">Paid outside your accounts, nothing is deducted.</span>
                                )}
                            </>
                        )}

                        <div className="sheet-when">
                            <label className="field">
                                <span>{selling ? "Sold on" : "Bought on"}</span>
                                <input
                                    autoComplete="off"
                                    className="input"
                                    type="date"
                                    max={today()}
                                    value={day}
                                    onChange={(event) => setDay(event.target.value)}
                                />
                            </label>
                            {!trades && (
                                <label className="field">
                                    <span>Repeats</span>
                                    <select
                                        className="input"
                                        value={repeats}
                                        onChange={(event) => setRepeats(event.target.value as Cadence | "")}
                                    >
                                        <option value="">Doesn't repeat</option>
                                        {CADENCES.map((cadence) => (
                                            <option key={cadence} value={cadence}>
                                                {CADENCE_LABELS[cadence]}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                        </div>

                        {selling && (
                            <span className="gate-hint">
                                The money goes to {accountOf(heldAt)?.name ?? "the account it's held at"}.
                            </span>
                        )}

                        {repeats && (
                            <>
                                <label className="field">
                                    <span>Each time buy</span>
                                    <select
                                        className="input"
                                        value={basis}
                                        onChange={(event) => setBasis(event.target.value as BuyBasis)}
                                    >
                                        <option value="amount">
                                            The same amount{value && units ? ` · ${money(currency, value * units)}` : ""}
                                        </option>
                                        <option value="units">
                                            The same units{units ? ` · ${units}` : ""}
                                        </option>
                                    </select>
                                </label>
                                <span className="gate-hint">
                                    Bought automatically from {following(day, repeats)} at that day's price. Manage it in
                                    Settings.
                                </span>
                            </>
                        )}

                        {value && units && (
                            <span className="sheet-total">
                                {selling ? "Sale value" : "Position value"} {money(currency, value * units)}
                            </span>
                        )}
                    </>
                ) : (
                    <>
                        <label className="field">
                            <span>Description</span>
                            <input
                                autoComplete="off"
                                className="input"
                                placeholder="Optional, e.g. Albert Heijn"
                                value={name}
                                onChange={(event) => describe(event.target.value)}
                            />
                        </label>

                        <div className="sheet-pair">
                            <label className="field">
                                <span>{mode === "transfer" ? "From" : "Account"}</span>
                                <select
                                    className="input"
                                    value={from}
                                    onChange={(event) => setFromId(event.target.value)}
                                >
                                    {accounts?.map((account) => (
                                        <option key={account.id} value={account.id}>
                                            {account.name}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            {mode === "transfer" && (
                                <label className="field">
                                    <span>To</span>
                                    <select
                                        className="input"
                                        value={to}
                                        onChange={(event) => setToId(event.target.value)}
                                    >
                                        {accounts
                                            ?.filter((account) => account.id !== from)
                                            .map((account) => (
                                                <option key={account.id} value={account.id}>
                                                    {account.name}
                                                </option>
                                            ))}
                                    </select>
                                </label>
                            )}
                        </div>

                        <div className="sheet-when">
                            <label className="field">
                                <span>Date</span>
                                <input
                                    autoComplete="off"
                                    className="input"
                                    type="date"
                                    value={day}
                                    onChange={(event) => setDay(event.target.value)}
                                />
                            </label>
                            {!editing && !queue && (
                                <label className="field">
                                    <span>Repeats</span>
                                    <select
                                        className="input"
                                        value={repeats}
                                        onChange={(event) => setRepeats(event.target.value as Cadence | "")}
                                    >
                                        <option value="">Doesn't repeat</option>
                                        {CADENCES.map((cadence) => (
                                            <option key={cadence} value={cadence}>
                                                {CADENCE_LABELS[cadence]}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                        </div>
                        {repeats && !editing && !queue && (
                            <span className="gate-hint">
                                Logged automatically from {following(day, repeats)}. Manage it in Settings.
                            </span>
                        )}
                    </>
                )}
            </div>

            <div className="sheet-actions">
                <button className="btn btn-secondary" onClick={close}>
                    Cancel
                </button>
                <button
                    className="btn btn-primary sheet-save"
                    disabled={blocked || pending}
                    onClick={save}
                >
                    {selling ? "Record sale" : isHolding ? "Add holding" : value ? "Save entry" : "Enter an amount"}
                </button>
            </div>
        </Sheet>
    );
}
