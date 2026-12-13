import { cents } from "./money";
import type { Cents } from "./money";

export interface StatementRow {
    day: string;
    amount: Cents;
    name: string;
    currency?: string;
}

export const MAX_IMPORT_ENTRIES = 2000;

const MAX_NAME = 200;

function tidy(text: string): string {
    return text.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
}

function validDay(year: number, month: number, day: number): string | undefined {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
    return date.toISOString().slice(0, 10);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const LOCAL_MONTHS: Record<string, number> = { mrt: 3, mär: 3, mei: 5, mai: 5, okt: 10, dez: 12 };

function monthOf(word: string): number | undefined {
    const short = word.toLowerCase().slice(0, 3);
    const exact = MONTHS.indexOf(short);
    return exact >= 0 ? exact + 1 : LOCAL_MONTHS[short];
}

function fullYear(year: number): number {
    return year < 100 ? 2000 + year : year;
}

export function parseStatementDay(text: string, monthFirst = false): string | undefined {
    const value = text.trim();
    let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(value);
    if (match) return validDay(Number(match[1]), Number(match[2]), Number(match[3]));
    match = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
    if (match) return validDay(Number(match[1]), Number(match[2]), Number(match[3]));
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(value);
    if (match) {
        const [first, second] = [Number(match[1]), Number(match[2])];
        const year = fullYear(Number(match[3]));
        return monthFirst ? validDay(year, first, second) : validDay(year, second, first);
    }
    match = /^(\d{1,2})[\s.-]+([A-Za-zä]{3,})[\s.,-]+(\d{4}|\d{2})/.exec(value);
    if (match) {
        const month = monthOf(match[2]!);
        return month ? validDay(fullYear(Number(match[3])), month, Number(match[1])) : undefined;
    }
    match = /^([A-Za-zä]{3,})[\s.]+(\d{1,2}),?\s+(\d{4})/.exec(value);
    if (match) {
        const month = monthOf(match[1]!);
        return month ? validDay(Number(match[3]), month, Number(match[2])) : undefined;
    }
    return undefined;
}

export function parseStatementAmount(text: string): number | undefined {
    let value = text.replace(/[\s '’]/g, "");
    if (!value) return undefined;
    let negative = false;
    if (/^\(.*\)$/.test(value)) {
        negative = true;
        value = value.slice(1, -1);
    }
    value = value.replace(/[^\d.,+-]/g, "");
    if (value.startsWith("-") || value.endsWith("-")) negative = !negative;
    value = value.replace(/[+-]/g, "");
    if (!/\d/.test(value)) return undefined;

    const comma = value.lastIndexOf(",");
    const dot = value.lastIndexOf(".");
    let decimal = -1;
    if (comma >= 0 && dot >= 0) decimal = Math.max(comma, dot);
    else if (comma >= 0) decimal = value.indexOf(",") === comma && value.length - comma - 1 !== 3 ? comma : -1;
    else if (dot >= 0) decimal = value.indexOf(".") === dot && value.length - dot - 1 !== 3 ? dot : -1;

    const whole = (decimal >= 0 ? value.slice(0, decimal) : value).replace(/[.,]/g, "");
    const fraction = decimal >= 0 ? value.slice(decimal + 1) : "";
    const number = Number(`${whole || "0"}.${fraction || "0"}`);
    if (!Number.isFinite(number)) return undefined;
    return negative ? -number : number;
}

function splitCsv(text: string, delimiter: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;

    for (let at = 0; at < text.length; at++) {
        const char = text[at]!;
        if (quoted) {
            if (char === '"' && text[at + 1] === '"') {
                cell += '"';
                at++;
            } else if (char === '"') quoted = false;
            else cell += char;
        } else if (char === '"' && cell.trim() === "") {
            cell = "";
            quoted = true;
        } else if (char === delimiter) {
            row.push(cell);
            cell = "";
        } else if (char === "\n" || char === "\r") {
            if (char === "\r" && text[at + 1] === "\n") at++;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
        } else cell += char;
    }
    if (cell !== "" || row.length > 0) {
        row.push(cell);
        rows.push(row);
    }
    return rows.filter((cells) => cells.some((one) => one.trim() !== ""));
}

function label(header: string): string {
    return header
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const DATE_LABELS = [
    "completed date",
    "booking date",
    "buchungstag",
    "buchungsdatum",
    "boekdatum",
    "boekingsdatum",
    "transactiedatum",
    "transaction date",
    "date",
    "datum",
    "fecha",
    "data",
    "started date",
    "value date",
    "valutadatum",
    "wertstellung",
];

const AMOUNT_LABELS = ["amount", "bedrag", "betrag", "montant", "importe", "importo", "umsatz", "transactiebedrag"];

const NOT_AMOUNT = /balance|saldo|fee|original|foreign|exchange|rate|kurs/;

const OUT_LABELS = ["debit", "debet", "af", "soll", "paid out", "money out", "withdrawal", "withdrawals", "debit amount", "uitgaven"];

const IN_LABELS = ["credit", "bij", "haben", "paid in", "money in", "deposit", "deposits", "credit amount", "inkomsten"];

const DIRECTION_LABELS = ["af bij", "debit credit", "credit debit", "debet credit", "dc", "cd", "soll haben", "direction"];

const NAME_LABELS = [
    "naam omschrijving",
    "counterparty",
    "counterparty name",
    "partner name",
    "payee",
    "merchant",
    "name",
    "naam",
    "naam tegenpartij",
    "tegenpartij",
    "beguenstigter zahlungspflichtiger",
    "begunstigter zahlungspflichtiger",
    "auftraggeber empfanger",
    "empfanger",
    "zahlungsempfanger",
    "description",
    "omschrijving",
    "verwendungszweck",
    "buchungstext",
    "details",
    "transaction details",
    "libelle",
    "concepto",
    "descrizione",
    "reference",
    "payment reference",
    "mededelingen",
    "memo",
    "notes",
];

const CURRENCY_LABELS = ["currency", "valuta", "munt", "muntsoort", "wahrung", "devise", "divisa", "amount currency"];

const STATE_LABELS = ["state", "status"];

const DROPPED_STATES = /pending|reverted|declined|failed|cancel|rejected|geweigerd/i;

function column(labels: readonly string[], wanted: readonly string[], skip?: RegExp): number {
    for (const name of wanted) {
        const exact = labels.indexOf(name);
        if (exact >= 0) return exact;
    }
    for (const name of wanted) {
        const loose = labels.findIndex((one) => (one.startsWith(`${name} `) || one.endsWith(` ${name}`)) && !skip?.test(one));
        if (loose >= 0) return loose;
    }
    return -1;
}

type Layout = {
    date: number;
    amount: number;
    out: number;
    incoming: number;
    direction: number;
    names: number[];
    currency: number;
    state: number;
    impliedCurrency: string | undefined;
};

function layoutOf(headers: readonly string[]): Layout | undefined {
    const labels = headers.map(label);
    const date = column(labels, DATE_LABELS);
    const direction = column(labels, DIRECTION_LABELS);
    const amount = column(labels, AMOUNT_LABELS, NOT_AMOUNT);
    const taken = (index: number) => index === direction || index === amount;
    const out = labels.findIndex((one, index) => OUT_LABELS.includes(one) && !taken(index));
    const incoming = labels.findIndex((one, index) => IN_LABELS.includes(one) && !taken(index));
    if (date < 0 || (amount < 0 && (out < 0 || incoming < 0))) return undefined;

    const names = NAME_LABELS.map((name) => labels.indexOf(name)).filter((index) => index >= 0);
    const implied = amount >= 0 ? /\(([A-Za-z]{3})\)|\b([A-Z]{3})$/.exec(headers[amount]!.trim()) : null;

    return {
        date,
        amount,
        out,
        incoming,
        direction,
        names: [...new Set(names)],
        currency: column(labels, CURRENCY_LABELS),
        state: column(labels, STATE_LABELS),
        impliedCurrency: (implied?.[1] ?? implied?.[2])?.toUpperCase(),
    };
}

function delimiterOf(text: string): string {
    const head = text.split(/\r?\n/, 40);
    let best = ",";
    let score = 0;
    for (const candidate of [";", ",", "\t", "|"]) {
        const counts = head.map((line) => line.split(candidate).length - 1).filter((count) => count > 0);
        const total = counts.length * Math.min(...counts, Infinity);
        if (counts.length > 0 && total > score) {
            score = total;
            best = candidate;
        }
    }
    return best;
}

function amountOf(cells: readonly string[], layout: Layout): number | undefined {
    const read = (index: number) => (index >= 0 ? parseStatementAmount(cells[index] ?? "") : undefined);

    if (layout.amount >= 0) {
        const value = read(layout.amount);
        if (value === undefined) return undefined;
        if (layout.direction < 0) return value;
        const way = label(cells[layout.direction] ?? "");
        const outgoing = /^(af|d|dr|db|debit|debet|dbit|soll|s|out)$/.test(way);
        const incoming = /^(bij|c|cr|credit|crdt|haben|h|in)$/.test(way);
        return outgoing ? -Math.abs(value) : incoming ? Math.abs(value) : value;
    }

    const out = read(layout.out);
    const incoming = read(layout.incoming);
    if (out === undefined && incoming === undefined) return undefined;
    return Math.abs(incoming ?? 0) - Math.abs(out ?? 0);
}

function parseCsv(text: string): StatementRow[] {
    const rows = splitCsv(text, delimiterOf(text));
    const at = rows.slice(0, 40).findIndex((cells) => layoutOf(cells) !== undefined);
    if (at < 0) return [];
    const layout = layoutOf(rows[at]!)!;
    const body = rows.slice(at + 1);

    const dates = body.map((cells) => /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec((cells[layout.date] ?? "").trim()));
    const monthFirst =
        dates.some((match) => match && Number(match[2]) > 12) && !dates.some((match) => match && Number(match[1]) > 12);

    const found: StatementRow[] = [];
    for (const cells of body) {
        if (layout.state >= 0 && DROPPED_STATES.test(cells[layout.state] ?? "")) continue;
        const day = parseStatementDay(cells[layout.date] ?? "", monthFirst);
        const amount = amountOf(cells, layout);
        if (!day || amount === undefined) continue;
        const value = Math.round(amount * 100);
        if (value === 0) continue;

        const name = layout.names.map((index) => tidy(cells[index] ?? "")).find((one) => one !== "");
        const currency = (layout.currency >= 0 ? (cells[layout.currency] ?? "").trim().toUpperCase() : "") || layout.impliedCurrency;
        found.push({
            day,
            amount: cents(value),
            name: name ?? (value < 0 ? "Payment" : "Deposit"),
            ...(currency && /^[A-Z]{3}$/.test(currency) ? { currency } : {}),
        });
    }
    return found;
}

function unescapeXml(text: string): string {
    return text
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
        .replace(/&amp;/g, "&");
}

function inner(xml: string, tag: string): string | undefined {
    const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
    return match?.[1];
}

function parseCamt(text: string): StatementRow[] {
    const xml = text.replace(/<(\/?)[\w.-]+:/g, "<$1");
    const found: StatementRow[] = [];

    for (const [, entry] of xml.matchAll(/<Ntry>([\s\S]*?)<\/Ntry>/g)) {
        if (!entry) continue;
        const status = inner(entry, "Sts");
        if (status && /PDNG|INFO|FUTR/.test(status)) continue;

        const amount = /<Amt(?:\s+Ccy="([A-Za-z]{3})")?[^>]*>\s*([\d.]+)\s*<\/Amt>/.exec(entry);
        const date = inner(entry, "BookgDt") ?? inner(entry, "ValDt");
        const day = date ? parseStatementDay(inner(date, "Dt") ?? inner(date, "DtTm") ?? "") : undefined;
        if (!amount || !day) continue;

        const outgoing = (inner(entry, "CdtDbtInd") ?? "").trim() === "DBIT";
        const value = Math.round(Number(amount[2]) * 100);
        if (!Number.isFinite(value) || value === 0) continue;

        const party = inner(entry, outgoing ? "Cdtr" : "Dbtr");
        const name = [
            party ? inner(party, "Nm") : undefined,
            inner(entry, "Ustrd"),
            inner(entry, "AddtlNtryInf"),
            inner(entry, "AddtlTxInf"),
        ]
            .map((one) => tidy(unescapeXml(one ?? "")))
            .find((one) => one !== "");

        found.push({
            day,
            amount: cents(outgoing ? -value : value),
            name: name ?? (outgoing ? "Payment" : "Deposit"),
            ...(amount[1] ? { currency: amount[1].toUpperCase() } : {}),
        });
    }
    return found;
}

export function parseStatement(text: string): StatementRow[] {
    const clean = text.replace(/^﻿/, "");
    const rows = /^\s*</.test(clean) ? parseCamt(clean) : parseCsv(clean);
    return rows.sort((one, other) => (one.day < other.day ? 1 : one.day > other.day ? -1 : 0));
}

export function isStatementFile(name: string, type: string): boolean {
    return /\.(csv|tsv|txt|xml|camt|camt053)$/i.test(name) || /^text\/(csv|plain|xml|tab-separated-values)$|^application\/(xml|csv|vnd\.ms-excel)$/.test(type);
}
