import type { Currency, SharedTrip, Trip } from "@lofit/domain";
import { api, apiError, fromJson } from "./client";

export type TripDraft = { name: string; currency?: Currency; selfName: string; members: string[] };

export type TripPatch = { name?: string; settled?: boolean; shared?: boolean; editable?: boolean };

export type SharedExpenseDraft = Omit<TripExpenseDraft, "accountId" | "tagIds"> & { by: string };

export type TripExpenseDraft = {
    name: string;
    amount: number;
    currency?: Currency;
    paidBy: string;
    accountId?: string;
    shares: string[];
    tagIds: string[];
    occurredAt: string;
};

export type TripPaymentDraft = {
    from: string;
    to: string;
    amount: number;
    accountId?: string;
    outside?: boolean;
    occurredAt: string;
};

export type SharedPaymentDraft = { from: string; to: string; amount: number; occurredAt: string; by: string };

type Reply = { ok: boolean; status: number; headers: Headers; text(): Promise<string>; json(): Promise<unknown> };

async function tripFrom(response: Reply): Promise<Trip> {
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as Trip;
}

export async function fetchTrips(): Promise<readonly Trip[]> {
    const response = await api().trips.$get();
    if (!response.ok) throw await apiError(response);
    return fromJson(await response.json()) as Trip[];
}

export async function fetchSharedTrip(token: string): Promise<SharedTrip> {
    const response = await api()["shared-trips"][":token"].$get({ param: { token } });
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as SharedTrip;
}

export async function addTrip(draft: TripDraft): Promise<Trip> {
    return tripFrom(await api().trips.$post({ json: draft }));
}

export async function updateTrip(change: { id: string; patch: TripPatch }): Promise<Trip> {
    return tripFrom(await api().trips[":id"].$patch({ param: { id: change.id }, json: change.patch }));
}

export async function deleteTrip(id: string): Promise<void> {
    const response = await api().trips[":id"].$delete({ param: { id } });
    if (!response.ok) throw await apiError(response);
}

export async function addTripMember(change: { id: string; name: string }): Promise<Trip> {
    return tripFrom(await api().trips[":id"].members.$post({ param: { id: change.id }, json: { name: change.name } }));
}

export async function saveTripExpense(change: { id: string; expenseId?: string; draft: TripExpenseDraft }): Promise<Trip> {
    const expenses = api().trips[":id"].expenses;
    return tripFrom(
        change.expenseId
            ? await expenses[":itemId"].$patch({ param: { id: change.id, itemId: change.expenseId }, json: change.draft })
            : await expenses.$post({ param: { id: change.id }, json: change.draft }),
    );
}

export async function deleteTripExpense(change: { id: string; expenseId: string }): Promise<Trip> {
    return tripFrom(
        await api().trips[":id"].expenses[":itemId"].$delete({ param: { id: change.id, itemId: change.expenseId } }),
    );
}

export async function addTripPayment(change: { id: string; draft: TripPaymentDraft }): Promise<Trip> {
    return tripFrom(await api().trips[":id"].payments.$post({ param: { id: change.id }, json: change.draft }));
}

export async function deleteTripPayment(change: { id: string; paymentId: string }): Promise<Trip> {
    return tripFrom(
        await api().trips[":id"].payments[":itemId"].$delete({ param: { id: change.id, itemId: change.paymentId } }),
    );
}

export async function confirmTripPayment(change: {
    id: string;
    paymentId: string;
    accountId?: string | undefined;
    outside?: boolean | undefined;
}): Promise<Trip> {
    return tripFrom(
        await api().trips[":id"].payments[":itemId"].confirm.$post({
            param: { id: change.id, itemId: change.paymentId },
            json: change.outside ? { outside: true } : { accountId: change.accountId },
        }),
    );
}

async function sharedFrom(response: Reply): Promise<SharedTrip> {
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as SharedTrip;
}

export async function joinSharedTrip(change: { token: string; name: string }): Promise<{ memberId: string; trip: SharedTrip }> {
    const response = await api()["shared-trips"][":token"].members.$post({
        param: { token: change.token },
        json: { name: change.name },
    });
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as { memberId: string; trip: SharedTrip };
}

export async function saveSharedExpense(change: {
    token: string;
    expenseId?: string;
    draft: SharedExpenseDraft;
}): Promise<SharedTrip> {
    const expenses = api()["shared-trips"][":token"].expenses;
    return sharedFrom(
        change.expenseId
            ? await expenses[":itemId"].$patch({ param: { token: change.token, itemId: change.expenseId }, json: change.draft })
            : await expenses.$post({ param: { token: change.token }, json: change.draft }),
    );
}

export async function deleteSharedExpense(change: { token: string; expenseId: string }): Promise<SharedTrip> {
    return sharedFrom(
        await api()["shared-trips"][":token"].expenses[":itemId"].$delete({
            param: { token: change.token, itemId: change.expenseId },
        }),
    );
}

export async function addSharedPayment(change: { token: string; draft: SharedPaymentDraft }): Promise<SharedTrip> {
    return sharedFrom(
        await api()["shared-trips"][":token"].payments.$post({ param: { token: change.token }, json: change.draft }),
    );
}

export async function deleteSharedPayment(change: { token: string; paymentId: string }): Promise<SharedTrip> {
    return sharedFrom(
        await api()["shared-trips"][":token"].payments[":itemId"].$delete({
            param: { token: change.token, itemId: change.paymentId },
        }),
    );
}
