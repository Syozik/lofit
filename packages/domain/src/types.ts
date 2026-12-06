import type { Cents } from "./money";
import type { QuoteRef } from "./quote";

export const PROVENANCES = ["synced", "manual", "derived"] as const;

export type Provenance = (typeof PROVENANCES)[number];

export const ALL_GROUPS_LABEL = "All";

export const ASSET_TYPES = ["stock", "etf", "crypto", "other"] as const;

export type AssetType = (typeof ASSET_TYPES)[number];

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
    stock: "Stock",
    etf: "ETF",
    crypto: "Crypto",
    other: "Other",
};

export interface AccountChange {
    amount: Cents;
    period: string;
    favourable: boolean;
}

export interface AccountDetail {
    label: string;
    value: string;
}

export const TRADE_SIDES = ["buy", "sell"] as const;

export type TradeSide = (typeof TRADE_SIDES)[number];

export const TRADE_SOURCES = ["manual", "recurring", "opening"] as const;

export type TradeSource = (typeof TRADE_SOURCES)[number];

export const TRANSACTION_KINDS = ["expense", "income", "transfer"] as const;

export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

export const KIND_LABELS: Record<TransactionKind, string> = {
    expense: "Expense",
    income: "Income",
    transfer: "Transfer",
};

export interface ImportDraft {
    name: string;
    kind: "expense" | "income" | "transfer";
    amount: Cents;
    day: string;
    accountId?: string;
    toAccountId?: string;
    tagIds: string[];
    currency?: string;
}

export interface ScreenshotImport {
    drafts: ImportDraft[];
    skipped: number;
}

export interface HoldingDraft {
    side: TradeSide;
    symbol: string;
    name: string;
    type: AssetType;
    quantity: number;
    price: Cents;
    currency: string;
    day: string;
    accountId?: string;
    holdingId?: string;
    quote?: QuoteRef;
    tried?: string;
}

export interface HoldingImport {
    drafts: HoldingDraft[];
    skipped: number;
    unmatched: number;
}

export interface Budget {
    tagId: string;
    limit: Cents;
}
