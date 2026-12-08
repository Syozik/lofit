import { HIDDEN_AMOUNT, amountsHidden } from "@lofit/domain";

const formats = new Map<string, Intl.NumberFormat>();

export function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    const key = `${locale}|${JSON.stringify(options)}`;
    let format = formats.get(key);
    if (!format) {
        format = new Intl.NumberFormat(locale, options);
        formats.set(key, format);
    }
    return format;
}

export function currencyFormat(currency: string): { format: (value: number) => string } {
    const format = numberFormat("en-IE", { style: "currency", currency });
    if (!amountsHidden()) return format;
    const masked = format.format(0).replace(/[\d.,]+/, HIDDEN_AMOUNT);
    return { format: () => masked };
}

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function wholeAmount(value: number): string {
    return amountsHidden() ? HIDDEN_AMOUNT : whole.format(Math.round(Math.abs(value) / 100));
}
