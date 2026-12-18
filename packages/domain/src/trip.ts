import { cents } from "./money";
import type { Cents, Currency } from "./money";

export interface TripMember {
    id: string;
    name: string;
    self: boolean;
}

export interface TripExpense {
    id: string;
    name: string;
    amount: Cents;
    paidBy: string;
    shares: readonly string[];
    occurredAt: string;
    original?: { amount: Cents; currency: Currency };
    accountId?: string;
    tagIds?: readonly string[];
    addedBy?: string;
}

export interface TripPayment {
    id: string;
    from: string;
    to: string;
    amount: Cents;
    occurredAt: string;
    accountId?: string;
    pending?: boolean;
    addedBy?: string;
}

export interface Trip {
    id: string;
    name: string;
    currency: Currency;
    accountId: string;
    members: readonly TripMember[];
    expenses: readonly TripExpense[];
    payments: readonly TripPayment[];
    settledAt?: string;
    shareToken?: string;
    editToken?: string;
    managedBy?: string;
}

export type SharedTrip = Omit<Trip, "id" | "accountId" | "shareToken" | "editToken"> & { canEdit: boolean };

export type TripLedger = Pick<Trip, "members" | "expenses" | "payments">;

export interface TripTransfer {
    from: string;
    to: string;
    amount: Cents;
}

export function splitShares(amount: Cents, shares: readonly string[], paidBy: string): Map<string, Cents> {
    const even = Math.floor(amount / shares.length);
    const left = amount - even * shares.length;
    const absorbs = shares.includes(paidBy);
    return new Map(
        shares.map((id, index) => {
            const extra = absorbs ? (id === paidBy ? left : 0) : index < left ? 1 : 0;
            return [id, cents(even + extra)];
        }),
    );
}

export function tripTotal(trip: Pick<Trip, "expenses">): Cents {
    return cents(trip.expenses.reduce((sum, expense) => sum + expense.amount, 0));
}

export function shareOf(expense: Pick<TripExpense, "amount" | "shares" | "paidBy">, memberId: string): Cents {
    return splitShares(expense.amount, expense.shares, expense.paidBy).get(memberId) ?? cents(0);
}

export function memberSpend(trip: Pick<Trip, "expenses">, memberId: string): Cents {
    return cents(trip.expenses.reduce((sum, expense) => sum + shareOf(expense, memberId), 0));
}

export function tripBalances(trip: TripLedger): Map<string, Cents> {
    const balances = new Map<string, number>(trip.members.map((member) => [member.id, 0]));
    const shift = (id: string, delta: number) => balances.set(id, (balances.get(id) ?? 0) + delta);

    for (const expense of trip.expenses) {
        shift(expense.paidBy, expense.amount);
        for (const [id, share] of splitShares(expense.amount, expense.shares, expense.paidBy)) shift(id, -share);
    }
    for (const payment of trip.payments) {
        shift(payment.from, payment.amount);
        shift(payment.to, -payment.amount);
    }

    return new Map([...balances].map(([id, balance]) => [id, cents(balance)]));
}

export function settlePlan(balances: ReadonlyMap<string, Cents>): TripTransfer[] {
    const owed = [...balances].filter(([, balance]) => balance > 0).map(([id, left]) => ({ id, left: left as number }));
    const owing = [...balances].filter(([, balance]) => balance < 0).map(([id, left]) => ({ id, left: -left }));
    const plan: TripTransfer[] = [];

    while (owed.length > 0 && owing.length > 0) {
        owed.sort((one, other) => other.left - one.left);
        owing.sort((one, other) => other.left - one.left);
        const to = owed[0]!;
        const from = owing[0]!;
        const amount = Math.min(to.left, from.left);
        plan.push({ from: from.id, to: to.id, amount: cents(amount) });
        to.left -= amount;
        from.left -= amount;
        if (to.left === 0) owed.shift();
        if (from.left === 0) owing.shift();
    }

    return plan;
}
