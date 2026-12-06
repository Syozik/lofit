import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ASSET_TYPES, cents, quoteKey, toBase } from "@lofit/domain";
import type { AssetType, HoldingDraft, HoldingImport, QuoteRef, TradeSide } from "@lofit/domain";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { fetchCoingeckoPrices } from "../prices/coingecko";
import { perBase } from "../prices/rates";
import { fetchYahooPrice } from "../prices/yahoo";
import { anthropic, isDay, MODEL, source } from "./extract";
import type { MediaType } from "./extract";

const SYSTEM = `You read screenshots from brokerage, banking and crypto apps for a personal finance app and turn them into investment trades.

The input is one of:
- A portfolio or positions screen listing what is held: set kind to "positions" and return one row per position visible in full.
- A trade confirmation, order history or activity list: set kind to "trades" and return one row per executed buy or sell. Skip cancelled, pending and rejected orders, dividends, fees, interest, deposits and withdrawals.
Set kind to "none" and return no rows for anything else.

For every row:
- side: "buy" or "sell" for trades; null for positions.
- name: the instrument's name as shown.
- symbol: the ticker as shown, otherwise null.
- holding: the key (like "H2") of the user's holding this row is, matched by ticker, ISIN, name or live symbol, otherwise null. A holding at a different account than the one this screen belongs to is not a match.
- liveSymbol: the id to fetch a live price with. For stocks and ETFs, the Yahoo Finance ticker of the listing that trades in the currency shown: US listings without a suffix (GOOG), others with their exchange suffix (VWCE.DE, IWDA.AS, VUSA.L). For crypto, the CoinGecko coin id (bitcoin). Null when unsure.
- type: "stock", "etf", "crypto" or "other" (bonds, funds, commodities).
- quantity: the units, shares or coins as a positive number.
- price: for trades, the execution price per unit; for positions, the average buy price per unit. When only a total is shown, divide it by the quantity. Null when neither is shown.
- currentPrice: for positions, the current price per unit, or the current value divided by the quantity; null when not shown and for trades.
- currency: the ISO 4217 code of the prices.
- day: for trades, the execution day in YYYY-MM-DD, resolving relative or partial dates against the date the user gives; null for positions and when no date is shown.
- account: the exact name of the user's account this screen belongs to (match the broker, app or account name), otherwise null.`;

const extraction = z.object({
    kind: z.enum(["positions", "trades", "none"]),
    rows: z.array(
        z.object({
            side: z.enum(["buy", "sell"]).nullable(),
            name: z.string(),
            symbol: z.string().nullable(),
            holding: z.string().nullable(),
            liveSymbol: z.string().nullable(),
            type: z.enum(ASSET_TYPES),
            quantity: z.number(),
            price: z.number().nullable(),
            currentPrice: z.number().nullable(),
            currency: z.string(),
            day: z.string().nullable(),
            account: z.string().nullable(),
        }),
    ),
});

type Row = z.infer<typeof extraction>["rows"][number];

export type OwnHolding = {
    id: string;
    symbol: string;
    name: string;
    type: AssetType;
    accountId: string;
    quantity: number;
    currency: string;
    quote: QuoteRef | null;
};

type OwnAccount = { id: string; name: string; subtitle: string };

export type Logged = {
    holdingId: string;
    side: TradeSide;
    day: string;
    quantity: number;
};

type Context = {
    image: string;
    mediaType: MediaType;
    today: string;
    currency: string;
    accounts: readonly OwnAccount[];
    holdings: readonly OwnHolding[];
    logged: readonly Logged[];
};

const SAME = 1e-9;

function loggedKey(trade: Logged): string {
    return `${trade.holdingId}|${trade.side}|${trade.day}|${trade.quantity.toFixed(8)}`;
}

function quoteOf(type: AssetType, live: string | null): QuoteRef | undefined {
    const wanted = live?.trim();
    if (!wanted) return undefined;
    return type === "crypto"
        ? { source: "coingecko", id: wanted.toLowerCase() }
        : { source: "yahoo", symbol: wanted.toUpperCase() };
}

async function priceable(quotes: readonly QuoteRef[]): Promise<Set<string>> {
    const found = new Set<string>();
    const unique = [...new Map(quotes.map((quote) => [quoteKey(quote), quote])).values()];
    const coins = unique.flatMap((quote) => (quote.source === "coingecko" ? [quote.id] : []));

    await Promise.all([
        coins.length === 0
            ? undefined
            : fetchCoingeckoPrices(coins).then(
                  (prices) => {
                      for (const id of prices.keys()) found.add(quoteKey({ source: "coingecko", id }));
                  },
                  () => undefined,
              ),
        ...unique.map(async (quote) => {
            if (quote.source !== "yahoo") return;
            const price = await fetchYahooPrice(quote.symbol).catch(() => undefined);
            if (price) found.add(quoteKey(quote));
        }),
    ]);

    return found;
}

function describe(holding: OwnHolding, key: string, accountName: string | undefined): string {
    const live = holding.quote
        ? ` (live ${holding.quote.source === "yahoo" ? holding.quote.symbol : holding.quote.id})`
        : "";
    return `${key}: ${holding.symbol}, ${holding.name}, ${holding.type}, ${holding.quantity} units at ${accountName ?? "an account"}${live}`;
}

function shownSymbol(row: Row): string {
    const raw = row.symbol?.trim() || row.liveSymbol?.trim().split(".")[0] || row.name.trim();
    return raw.toUpperCase().slice(0, 20);
}

async function inCurrency(price: number, from: string, to: string): Promise<number> {
    if (from === to) return price;
    const rate = await perBase(from, to);
    return rate ? toBase(cents(price), rate) : price;
}

export async function extractHoldingDrafts({
    image,
    mediaType,
    today,
    currency,
    accounts,
    holdings,
    logged,
}: Context): Promise<HoldingImport> {
    const keys = new Map(holdings.map((holding, index) => [`H${index + 1}`, holding]));
    const accountName = (id: string) => accounts.find((account) => account.id === id)?.name;

    const response = await anthropic().beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(extraction) },
        system: SYSTEM,
        messages: [
            {
                role: "user",
                content: [
                    source(image, mediaType),
                    {
                        type: "text",
                        text: [
                            `Today is ${today}.`,
                            `My currency is ${currency}.`,
                            `My accounts: ${
                                accounts
                                    .map((account) =>
                                        account.subtitle ? `${account.name} (${account.subtitle})` : account.name,
                                    )
                                    .join("; ") || "none"
                            }.`,
                            `My holdings: ${
                                [...keys]
                                    .map(([key, holding]) => describe(holding, key, accountName(holding.accountId)))
                                    .join("; ") || "none"
                            }.`,
                        ].join("\n"),
                    },
                ],
            },
        ],
    });

    if (response.stop_reason === "refusal") {
        throw new HTTPException(422, { message: "This file could not be read" });
    }
    const parsed = response.parsed_output;
    if (!parsed) {
        throw new HTTPException(502, {
            message: "Could not read holdings from this file",
        });
    }

    const accountId = new Map(accounts.map((account) => [account.name.toLowerCase(), account.id]));
    const seen = new Set(logged.map(loggedKey));
    const positions = parsed.kind === "positions";
    let skipped = 0;
    let unmatched = 0;
    const drafts: HoldingDraft[] = [];

    for (const row of parsed.rows) {
        if (!(row.quantity > 0) || row.name.trim() === "") continue;
        const held = row.holding ? keys.get(row.holding) : undefined;
        const rowCurrency = row.currency.toUpperCase();
        const day = row.day && isDay(row.day) && row.day <= today ? row.day : today;

        let side: TradeSide;
        let quantity: number;
        let unit: number | null;
        if (positions) {
            const difference = row.quantity - (held?.quantity ?? 0);
            if (Math.abs(difference) < SAME) {
                skipped += 1;
                continue;
            }
            side = difference > 0 ? "buy" : "sell";
            quantity = Math.abs(difference);
            unit = held ? (row.currentPrice ?? row.price) : (row.price ?? row.currentPrice);
        } else {
            side = row.side ?? "buy";
            quantity = row.quantity;
            unit = row.price;
        }
        if (unit === null || !(unit > 0)) continue;

        if (side === "sell" && !held) {
            unmatched += 1;
            continue;
        }

        if (held && !positions) {
            const key = loggedKey({ holdingId: held.id, side, day, quantity });
            if (seen.has(key)) {
                skipped += 1;
                continue;
            }
            seen.add(key);
        }

        let price = Math.round(unit * 100);
        let draftCurrency = rowCurrency;
        if (held && side === "sell" && rowCurrency !== held.currency) {
            price = await inCurrency(price, rowCurrency, held.currency);
            draftCurrency = held.currency;
        }

        const draft: HoldingDraft = held
            ? {
                  side,
                  symbol: held.symbol,
                  name: held.name,
                  type: held.type,
                  quantity,
                  price: cents(price),
                  currency: draftCurrency,
                  day,
                  accountId: held.accountId,
                  holdingId: held.id,
                  ...(held.quote ? { quote: held.quote } : {}),
              }
            : {
                  side,
                  symbol: shownSymbol(row),
                  name: row.name.trim(),
                  type: row.type,
                  quantity,
                  price: cents(price),
                  currency: draftCurrency,
                  day,
              };

        if (!held) {
            const account = row.account ? accountId.get(row.account.toLowerCase()) : undefined;
            if (account) draft.accountId = account;
            const quote = quoteOf(row.type, row.liveSymbol);
            if (quote) draft.quote = quote;
        }
        drafts.push(draft);
    }

    const unchecked = drafts.flatMap((draft) => (draft.quote && !draft.holdingId ? [draft.quote] : []));
    const live = unchecked.length > 0 ? await priceable(unchecked) : new Set<string>();
    for (const draft of drafts) {
        if (!draft.quote || draft.holdingId || live.has(quoteKey(draft.quote))) continue;
        draft.tried = draft.quote.source === "yahoo" ? draft.quote.symbol : draft.quote.id;
        delete draft.quote;
    }

    return { drafts, skipped, unmatched };
}
