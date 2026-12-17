import type Anthropic from "@anthropic-ai/sdk";
import { ASSET_TYPE_LABELS, INSIGHT_CONFIDENCES } from "@lofit/domain";
import type { AssetType, InsightConfidence, InsightDriver, InsightSource, QuoteRef } from "@lofit/domain";
import { z } from "zod";
import { anthropic, MODEL } from "../imports/extract";

const MAX_TURNS = 5;
const MAX_SEARCHES = 4;
const MAX_DRIVERS = 4;
const MAX_SOURCES = 3;
const REQUEST_TIMEOUT_MS = 150_000;
const DEADLINE_MS = 240_000;

const SYSTEM = `You explain recent price moves of investments for a personal finance app. The reader holds the asset and wants to know, in plain language, why its price moved over a period and what might matter next. It is background reading for them, not advice.

Each request gives you one asset, a period and the price move over that period. Search the web for news from that period, then answer through the report tool.

How to research:
- Search for the asset by its company or fund name and ticker, together with the month and year, and look for what was published inside the period. Prefer primary reporting and established financial news over forums and price-prediction sites.
- For a single stock, look for company news first (earnings, guidance, analyst rating changes, deals, legal or regulatory news, management changes), then for sector and market-wide causes.
- A fund or ETF has no company news. Explain its move through what it holds: the index or sector it tracks, its largest holdings, interest rates, currency moves and market sentiment.
- For crypto, look for regulation, fund flows, exchange or protocol events and broad risk sentiment.
- Check whether the wider market or sector moved the same way. A move that only mirrors the market should be described as that.

How to report:
- summary: one or two sentences that say what happened and the main reason, in plain words.
- drivers: one to four causes, most important first. Each has a short title, a detail of one or two sentences with the concrete facts (figures, dates, names), and the URLs of the search results that support it. Use only URLs your searches returned, copied exactly.
- outlook: two or three sentences on what could move the price next: scheduled events such as earnings dates or central bank meetings, open questions, and the direction the news points in. Describe possibilities. Do not tell the reader to buy, sell or hold, and do not set price targets of your own.
- confidence: "high" when the news clearly explains the move, "medium" when it explains part of it, "low" when you found no clear cause.

When the news does not explain the move, say so plainly instead of stretching a weak story, and report what the market or sector did. Small moves often have no specific cause. Call the report tool exactly once, after you have finished searching.`;

const SEARCH: Anthropic.Beta.BetaWebSearchTool20260318 = {
    type: "web_search_20260318",
    name: "web_search",
    max_uses: MAX_SEARCHES,
};

const REPORT: Anthropic.Beta.BetaTool = {
    name: "report",
    description: "Report why the price moved over the period and what might matter next. Call it once, after searching.",
    strict: true,
    input_schema: {
        type: "object",
        properties: {
            summary: { type: "string" },
            drivers: {
                type: "array",
                items: {
                    type: "object",
                    properties: {
                        title: { type: "string" },
                        detail: { type: "string" },
                        sources: { type: "array", items: { type: "string" } },
                    },
                    required: ["title", "detail", "sources"],
                    additionalProperties: false,
                },
            },
            outlook: { type: "string" },
            confidence: { type: "string", enum: [...INSIGHT_CONFIDENCES] },
        },
        required: ["summary", "drivers", "outlook", "confidence"],
        additionalProperties: false,
    },
};

const reported = z.object({
    summary: z.string().trim().min(1),
    drivers: z.array(
        z.object({
            title: z.string().trim(),
            detail: z.string().trim(),
            sources: z.array(z.string()),
        }),
    ),
    outlook: z.string().trim(),
    confidence: z.string(),
});

export type Subject = {
    symbol: string;
    name: string;
    type: AssetType;
    quote: QuoteRef;
    currency: string;
    movePct: number;
    from: string;
    to: string;
    session: boolean;
};

export type Explanation = {
    summary: string;
    outlook: string;
    confidence: InsightConfidence;
    drivers: InsightDriver[];
};

function signed(pct: number): string {
    return `${pct < 0 ? "-" : "+"}${Math.abs(pct).toFixed(1)}%`;
}

function brief(subject: Subject, today: string): string {
    const listed =
        subject.quote.source === "yahoo"
            ? `Yahoo Finance symbol ${subject.quote.symbol}`
            : `CoinGecko id ${subject.quote.id}`;
    const period = subject.session
        ? `the latest trading session, ending ${subject.to} (previous close to the latest price)`
        : `${subject.from} to ${subject.to}`;

    return [
        `Today is ${today}.`,
        `Asset: ${subject.name} (${subject.symbol}), type ${ASSET_TYPE_LABELS[subject.type]}. ${listed}. Priced in ${subject.currency}.`,
        `Period: ${period}.`,
        `Price move over the period: ${signed(subject.movePct)} in ${subject.currency}.`,
    ].join("\n");
}

function sourceKey(url: string): string {
    try {
        const parsed = new URL(url.trim());
        return `${parsed.host.toLowerCase().replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
    } catch {
        return url.trim();
    }
}

function collect(content: readonly Anthropic.Beta.BetaContentBlock[], found: Map<string, InsightSource>): void {
    for (const block of content) {
        if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) continue;
        for (const result of block.content) {
            found.set(sourceKey(result.url), { title: result.title, url: result.url });
        }
    }
}

function confidenceOf(value: string): InsightConfidence {
    const wanted = value.trim().toLowerCase();
    return INSIGHT_CONFIDENCES.find((level) => level === wanted) ?? "low";
}

function explanation(input: unknown, found: ReadonlyMap<string, InsightSource>): Explanation {
    const report = reported.parse(input);

    return {
        summary: report.summary,
        outlook: report.outlook,
        confidence: confidenceOf(report.confidence),
        drivers: report.drivers
            .filter((driver) => driver.title && driver.detail)
            .slice(0, MAX_DRIVERS)
            .map((driver) => {
                const sources = new Map<string, InsightSource>();
                for (const url of driver.sources) {
                    const source = found.get(sourceKey(url));
                    if (source) sources.set(source.url, source);
                }
                return {
                    title: driver.title,
                    detail: driver.detail,
                    sources: [...sources.values()].slice(0, MAX_SOURCES),
                };
            }),
    };
}

export async function explain(subject: Subject, today: string): Promise<Explanation> {
    const client = anthropic("News analysis");
    const signal = AbortSignal.timeout(DEADLINE_MS);
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: brief(subject, today) }];
    const found = new Map<string, InsightSource>();
    let container: string | undefined;

    for (let turn = 0; turn < MAX_TURNS; turn += 1) {
        const response = await client.beta.messages.create(
            {
                model: MODEL,
                max_tokens: 12000,
                betas: ["server-side-fallback-2026-07-01"],
                fallbacks: "default",
                output_config: { effort: "medium" },
                system: SYSTEM,
                tools: [SEARCH, REPORT],
                messages,
                ...(container ? { container } : {}),
            },
            { timeout: REQUEST_TIMEOUT_MS, maxRetries: 1, signal },
        );

        if (response.container) container = response.container.id;
        collect(response.content, found);

        if (response.stop_reason === "refusal") throw new Error(`Declined to explain ${subject.symbol}`);

        const call = response.content.find(
            (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use" && block.name === REPORT.name,
        );
        if (call && response.stop_reason !== "max_tokens") return explanation(call.input, found);

        messages.push({ role: "assistant", content: response.content });
        if (response.stop_reason === "pause_turn") continue;
        if (response.stop_reason !== "end_turn") break;
        messages.push({ role: "user", content: "Call the report tool now with what you found." });
    }

    throw new Error(`No report for ${subject.symbol}`);
}
