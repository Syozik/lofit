import { formatMoney } from "@lofit/domain";
import type { Cents, Currency } from "@lofit/domain";

export function tripStanding(balance: Cents, currency: Currency): string {
    if (balance === 0) return "All square";
    return `${balance > 0 ? "You're owed" : "You owe"} ${formatMoney(Math.abs(balance) as Cents, currency)}`;
}

export function sharedTripUrl(token: string): string {
    return `${window.location.origin}/t/${token}`;
}
