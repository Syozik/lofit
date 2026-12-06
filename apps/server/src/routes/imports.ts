import { zValidator } from "@hono/zod-validator";
import type { ImportDraft } from "@lofit/domain";
import { screenshotImportSchema } from "@lofit/domain/schemas";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { accounts, holdingTrades, holdings, tags, transactions } from "../db/schema";
import { invalidBody } from "../http";
import { extractDrafts } from "../imports/extract";
import { extractHoldingDrafts } from "../imports/holdings";
import { spend } from "../quota";

const IMPORTS_PER_DAY = 20;

function dayOf(instant: Date): string {
    return instant.toISOString().slice(0, 10);
}

function withoutDuplicates(drafts: readonly ImportDraft[], logged: ReadonlySet<string>): ImportDraft[] {
    const seen = new Set(logged);
    return drafts.filter((draft) => {
        const key = `${draft.day}|${draft.amount}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

const LIMIT_MESSAGE = "That's today's import limit. Try again tomorrow.";

export const importsRoute = new Hono<AuthEnv>()
    .post(
        "/screenshot",
        zValidator("json", screenshotImportSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const { image, mediaType } = c.req.valid("json");
            const userId = c.var.userId;
            spend(`import:${userId}`, IMPORTS_PER_DAY, 86_400_000, LIMIT_MESSAGE);

            const [accountRows, tagRows, existing] = await Promise.all([
                db
                    .select({
                        id: accounts.id,
                        name: accounts.name,
                        subtitle: accounts.subtitle,
                    })
                    .from(accounts)
                    .where(eq(accounts.userId, userId)),
                db
                    .select({ id: tags.id, name: tags.name, kind: tags.kind })
                    .from(tags)
                    .where(eq(tags.userId, userId))
                    .orderBy(asc(tags.position)),
                db
                    .select({
                        amount: transactions.amount,
                        occurredAt: transactions.occurredAt,
                    })
                    .from(transactions)
                    .where(eq(transactions.userId, userId)),
            ]);

            const drafts = await extractDrafts({
                image,
                mediaType,
                today: dayOf(new Date()),
                currency: c.var.currency,
                accounts: accountRows,
                tags: tagRows,
            });

            const logged = new Set(existing.map((row) => `${dayOf(row.occurredAt)}|${row.amount}`));
            const fresh = withoutDuplicates(drafts, logged);

            return c.json({ drafts: fresh, skipped: drafts.length - fresh.length });
        },
    )
    .post(
        "/holdings",
        zValidator("json", screenshotImportSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => {
            const { image, mediaType } = c.req.valid("json");
            const userId = c.var.userId;
            spend(`import:${userId}`, IMPORTS_PER_DAY, 86_400_000, LIMIT_MESSAGE);

            const [accountRows, holdingRows, tradeRows] = await Promise.all([
                db
                    .select({
                        id: accounts.id,
                        name: accounts.name,
                        subtitle: accounts.subtitle,
                    })
                    .from(accounts)
                    .where(eq(accounts.userId, userId)),
                db
                    .select({
                        id: holdings.id,
                        symbol: holdings.symbol,
                        name: holdings.name,
                        type: holdings.type,
                        accountId: holdings.accountId,
                        quantity: holdings.quantity,
                        currency: holdings.currency,
                        quote: holdings.quote,
                    })
                    .from(holdings)
                    .where(eq(holdings.userId, userId))
                    .orderBy(asc(holdings.symbol)),
                db
                    .select({
                        holdingId: holdingTrades.holdingId,
                        side: holdingTrades.side,
                        day: holdingTrades.day,
                        quantity: holdingTrades.quantity,
                    })
                    .from(holdingTrades)
                    .where(eq(holdingTrades.userId, userId)),
            ]);

            return c.json(
                await extractHoldingDrafts({
                    image,
                    mediaType,
                    today: dayOf(new Date()),
                    currency: c.var.currency,
                    accounts: accountRows,
                    holdings: holdingRows.map((row) => ({
                        ...row,
                        currency: row.currency ?? c.var.currency,
                    })),
                    logged: tradeRows,
                }),
            );
        },
    );
