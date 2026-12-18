import { z } from "zod";
import type { Cents } from "./money";
import { isDay, isInstant } from "./transaction";
import { CURRENCIES } from "./money";
import { ASSET_TYPES, TRANSACTION_KINDS } from "./types";
import { TAG_KINDS } from "./tag";
import { BUY_BASES, CADENCES } from "./recurring";
import { MAX_IMPORT_ENTRIES } from "./statement";
import { ANALYSIS_RANGES } from "./analysis";
import { MAX_INSIGHT_SYMBOLS } from "./insight";

const MAX_CENTS = 1e13;

const centsSchema = z.int().min(-MAX_CENTS).max(MAX_CENTS).transform((value) => value as Cents);

const MAX_TAGS = 10;

const instantSchema = z
    .string()
    .refine(isInstant, "Expected a UTC ISO-8601 instant, like 2026-07-29T17:42:00Z");

const daySchema = z.string().refine(isDay, "Expected a calendar day, like 2026-07-29");

const MAX_BACKFILL_DAYS = 400;

function backfillStart(): string {
    return new Date(Date.now() - MAX_BACKFILL_DAYS * 86_400_000).toISOString().slice(0, 10);
}

const repeatStartSchema = daySchema.refine(
    (day) => day >= backfillStart(),
    "A repeat can start at most about a year back",
);

export const newTransactionSchema = z
    .object({
        id: z.uuid().optional(),
        name: z.string().trim().min(1).max(200),
        kind: z.enum(TRANSACTION_KINDS),
        tagIds: z.array(z.uuid()).max(MAX_TAGS).default([]),
        accountId: z.uuid(),
        toAccountId: z.uuid().optional(),
        amount: centsSchema,
        toAmount: centsSchema.optional(),
        occurredAt: instantSchema,
        currency: z.enum(CURRENCIES).optional(),
    })
    .superRefine((entry, ctx) => {
        if (new Set(entry.tagIds).size !== entry.tagIds.length) {
            ctx.addIssue({ code: "custom", path: ["tagIds"], message: "The same tag twice" });
        }
        if (entry.kind === "transfer" && entry.tagIds.length > 0) {
            ctx.addIssue({ code: "custom", path: ["tagIds"], message: "Transfers have no tags" });
        }
        if (entry.toAccountId && entry.kind !== "transfer") {
            ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "Only transfers have a destination" });
        }
        if (entry.toAmount !== undefined && (!entry.toAccountId || entry.toAmount <= 0)) {
            ctx.addIssue({ code: "custom", path: ["toAmount"], message: "Only transfers receive a positive amount" });
        }
        if (entry.toAccountId && entry.toAccountId === entry.accountId) {
            ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "A transfer needs two different accounts" });
        }
        const signOk = entry.kind === "income" ? entry.amount > 0 : entry.amount < 0;
        if (!signOk) {
            ctx.addIssue({
                code: "custom",
                path: ["amount"],
                message: "Income is positive; expenses and transfers are negative",
            });
        }
    });

export const transactionImportSchema = z.object({
    keepBalances: z.boolean().default(false),
    entries: z.array(newTransactionSchema).min(1).max(MAX_IMPORT_ENTRIES),
});

const quoteSchema = z.discriminatedUnion("source", [
    z.object({
        source: z.literal("yahoo"),
        symbol: z
            .string()
            .trim()
            .min(1)
            .max(24)
            .transform((symbol) => symbol.toUpperCase()),
    }),
    z.object({
        source: z.literal("coingecko"),
        id: z
            .string()
            .trim()
            .min(1)
            .max(64)
            .transform((id) => id.toLowerCase()),
    }),
]);

const holdingSymbolSchema = z
    .string()
    .trim()
    .min(1)
    .max(20)
    .transform((symbol) => symbol.toUpperCase());

const holdingNameSchema = z.string().trim().min(1).max(200);

export const newHoldingSchema = z.object({
    symbol: holdingSymbolSchema,
    name: holdingNameSchema,
    type: z.enum(ASSET_TYPES),
    accountId: z.uuid(),
    quantity: z.number().positive().max(1e12),
    price: centsSchema.refine((price) => price > 0, "Price must be positive"),
    currency: z.enum(CURRENCIES).default("EUR"),
    pricedAt: instantSchema.optional(),
    heldSince: daySchema.optional(),
    quote: quoteSchema.optional(),
    fromAccountId: z.uuid().nullable().optional(),
    repeats: z.object({ cadence: z.enum(CADENCES), basis: z.enum(BUY_BASES) }).optional(),
}).superRefine((holding, ctx) => {
    if (holding.repeats && holding.heldSince && holding.heldSince < backfillStart()) {
        ctx.addIssue({ code: "custom", path: ["heldSince"], message: "A repeat can start at most about a year back" });
    }
});

export const newTagSchema = z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(40),
    kind: z.enum(TAG_KINDS).default("expense"),
});

export const SCREENSHOT_TYPES = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "application/pdf",
] as const;

const MAX_SCREENSHOT_BASE64 = 7_000_000;

export const screenshotImportSchema = z.object({
    image: z.string().min(1).max(MAX_SCREENSHOT_BASE64),
    mediaType: z.enum(SCREENSHOT_TYPES),
});

export const budgetLimitSchema = z.object({
    limit: centsSchema.refine((value) => value > 0, "A budget is a positive amount"),
});

export const newAccountSchema = z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(100),
    subtitle: z.string().trim().max(100).default(""),
    groupId: z.uuid(),
    balance: centsSchema,
    currency: z.enum(CURRENCIES).optional(),
});

export const accountBalanceSchema = z.object({
    balance: centsSchema,
});

export const holdingPatchSchema = z.object({
    quantity: z.number().positive().max(1e12),
    cost: centsSchema.refine((cost) => cost >= 0, "Cost cannot be negative"),
    heldSince: daySchema.optional(),
    symbol: holdingSymbolSchema.optional(),
    name: holdingNameSchema.optional(),
    quote: quoteSchema.nullable().optional(),
});

export const tradePatchSchema = z.object({
    quantity: z.number().positive().max(1e12),
    price: centsSchema.refine((price) => price > 0, "Price must be positive"),
    day: daySchema,
});

export const sellHoldingSchema = z.object({
    quantity: z.number().positive().max(1e12),
    price: centsSchema.refine((price) => price > 0, "Price must be positive"),
    day: daySchema.optional(),
});

export const newGroupSchema = z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(40),
});

export const settingsSchema = z.object({
    currency: z.enum(CURRENCIES),
});

export const newRecurringSchema = z
    .object({
        id: z.uuid().optional(),
        name: z.string().trim().min(1).max(200),
        kind: z.enum(TRANSACTION_KINDS),
        tagIds: z.array(z.uuid()).max(MAX_TAGS).default([]),
        accountId: z.uuid(),
        toAccountId: z.uuid().optional(),
        amount: centsSchema,
        toAmount: centsSchema.optional(),
        currency: z.enum(CURRENCIES),
        cadence: z.enum(CADENCES),
        anchor: repeatStartSchema,
    })
    .superRefine((entry, ctx) => {
        if (entry.kind === "transfer" ? !entry.toAccountId : entry.toAccountId) {
            ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "Only transfers have a destination" });
        }
        if (entry.toAccountId === entry.accountId) {
            ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "A transfer needs two different accounts" });
        }
        const signOk = entry.kind === "income" ? entry.amount > 0 : entry.amount < 0;
        if (!signOk) {
            ctx.addIssue({ code: "custom", path: ["amount"], message: "Income is positive; expenses and transfers are negative" });
        }
        if (entry.toAmount !== undefined && (!entry.toAccountId || entry.toAmount <= 0)) {
            ctx.addIssue({ code: "custom", path: ["toAmount"], message: "Only transfers receive a positive amount" });
        }
    });

export const recurringPatchSchema = z.object({
    name: z.string().trim().min(1).max(200).optional(),
    amount: centsSchema.optional(),
    cadence: z.enum(CADENCES).optional(),
    nextDue: repeatStartSchema.optional(),
    paused: z.boolean().optional(),
});

export const recurringBuyPatchSchema = z.object({
    amount: centsSchema.refine((amount) => amount > 0, "Amount must be positive").optional(),
    quantity: z.number().positive().max(1e12).optional(),
    paused: z.boolean().optional(),
});

const MAX_TRIP_PEOPLE = 30;

const personNameSchema = z.string().trim().min(1).max(40);

const positiveCentsSchema = centsSchema.refine((value) => value > 0, "Enter a positive amount");

export const newTripSchema = z.object({
    name: z.string().trim().min(1).max(100),
    currency: z.enum(CURRENCIES).optional(),
    selfName: personNameSchema,
    members: z.array(personNameSchema).min(1).max(MAX_TRIP_PEOPLE - 1),
});

export const tripPatchSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    settled: z.boolean().optional(),
    shared: z.boolean().optional(),
    editable: z.boolean().optional(),
});

export const tripMemberSchema = z.object({ name: personNameSchema });

export const tripExpenseSchema = z.object({
    name: z.string().trim().min(1).max(200),
    amount: positiveCentsSchema,
    currency: z.enum(CURRENCIES).optional(),
    paidBy: z.uuid(),
    accountId: z.uuid().optional(),
    shares: z
        .array(z.uuid())
        .min(1)
        .max(MAX_TRIP_PEOPLE)
        .refine((ids) => new Set(ids).size === ids.length, "The same person twice"),
    tagIds: z.array(z.uuid()).max(MAX_TAGS).default([]),
    occurredAt: instantSchema,
});

export const tripPaymentSchema = z
    .object({
        from: z.uuid(),
        to: z.uuid(),
        amount: positiveCentsSchema,
        accountId: z.uuid().optional(),
        outside: z.boolean().optional(),
        occurredAt: instantSchema,
    })
    .refine((payment) => payment.from !== payment.to, "A payment needs two different people")
    .refine((payment) => !(payment.outside && payment.accountId), "A payment outside lofit has no account");

export const linkTripSchema = z.object({
    name: z.string().trim().min(1).max(100),
    accountId: z.uuid(),
    members: z
        .array(z.object({ id: z.uuid(), name: personNameSchema, self: z.boolean() }))
        .min(1)
        .max(MAX_TRIP_PEOPLE)
        .refine((members) => members.filter((member) => member.self).length === 1, "Exactly one person is you"),
    expenses: z
        .array(
            z.object({
                id: z.uuid(),
                name: z.string().trim().min(1).max(200),
                amount: positiveCentsSchema,
                paidBy: z.uuid(),
                shares: z
                    .array(z.uuid())
                    .min(1)
                    .max(MAX_TRIP_PEOPLE)
                    .refine((ids) => new Set(ids).size === ids.length, "The same person twice"),
                occurredAt: instantSchema,
            }),
        )
        .max(1000),
    payments: z
        .array(
            z.object({
                id: z.uuid(),
                from: z.uuid(),
                to: z.uuid(),
                amount: positiveCentsSchema,
                occurredAt: instantSchema,
            }),
        )
        .max(1000),
});

export const tripConfirmSchema = z
    .object({ accountId: z.uuid().optional(), outside: z.boolean().optional() })
    .refine((choice) => Boolean(choice.accountId) !== Boolean(choice.outside), "Pick an account or settle outside lofit");

export const sharedPaymentSchema = z
    .object({
        from: z.uuid(),
        to: z.uuid(),
        amount: positiveCentsSchema,
        occurredAt: instantSchema,
        by: z.uuid(),
    })
    .refine((payment) => payment.from !== payment.to, "A payment needs two different people");

export const sharedExpenseSchema = z.object({
    name: z.string().trim().min(1).max(200),
    amount: positiveCentsSchema,
    currency: z.enum(CURRENCIES).optional(),
    paidBy: z.uuid(),
    shares: z
        .array(z.uuid())
        .min(1)
        .max(MAX_TRIP_PEOPLE)
        .refine((ids) => new Set(ids).size === ids.length, "The same person twice"),
    occurredAt: instantSchema,
    by: z.uuid(),
});

const analysisWindowShape = {
    range: z.enum(ANALYSIS_RANGES),
    from: daySchema.optional(),
    to: daySchema.optional(),
};

function customHasDays(window: { range: string; from?: string | undefined; to?: string | undefined }): boolean {
    return window.range !== "custom" || (window.from !== undefined && window.to !== undefined && window.from < window.to);
}

const CUSTOM_MESSAGE = "A custom range needs a from day before its to day";

export const analysisWindowSchema = z.object(analysisWindowShape).refine(customHasDays, CUSTOM_MESSAGE);

export const insightRequestSchema = z
    .object({
        ...analysisWindowShape,
        symbols: z.array(z.string().trim().min(1).max(40)).min(1).max(MAX_INSIGHT_SYMBOLS),
    })
    .refine(customHasDays, CUSTOM_MESSAGE);
