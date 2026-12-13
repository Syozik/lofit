import type { SharedTrip, Trip } from "@lofit/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    addSharedPayment,
    addTrip,
    addTripMember,
    addTripPayment,
    confirmTripPayment,
    deleteSharedPayment,
    deleteTrip,
    deleteTripExpense,
    deleteSharedExpense,
    deleteTripPayment,
    fetchSharedTrip,
    joinSharedTrip,
    saveSharedExpense,
    fetchTrips,
    saveTripExpense,
    updateTrip,
} from "./trips";

const LEDGER = new Set(["trips", "accounts", "transactions", "snapshots"]);

export function useTrips(enabled = true) {
    return useQuery({ queryKey: ["trips"], queryFn: fetchTrips, enabled });
}

export function useSharedTrip(token: string) {
    return useQuery<SharedTrip>({ queryKey: ["shared-trip", token], queryFn: () => fetchSharedTrip(token),
        retry: false,
        refetchInterval: 30_000,
    });
}

function useTripChange<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
    const client = useQueryClient();
    return useMutation<Output, Error, Input>({
        mutationFn,
        onSuccess: (result) => {
            if (result && typeof result === "object" && "members" in result) {
                const trip = result as unknown as Trip;
                client.setQueryData<readonly Trip[]>(["trips"], (trips) =>
                    trips?.some((one) => one.id === trip.id)
                        ? trips.map((one) => (one.id === trip.id ? trip : one))
                        : [...(trips ?? []), trip],
                );
            }
            return client.invalidateQueries({ predicate: (query) => LEDGER.has(String(query.queryKey[0])) });
        },
    });
}

export const useAddTrip = () => useTripChange(addTrip);
export const useUpdateTrip = () => useTripChange(updateTrip);
export const useDeleteTrip = () => useTripChange(deleteTrip);
export const useAddTripMember = () => useTripChange(addTripMember);
export const useSaveTripExpense = () => useTripChange(saveTripExpense);
export const useDeleteTripExpense = () => useTripChange(deleteTripExpense);
export const useAddTripPayment = () => useTripChange(addTripPayment);
export const useDeleteTripPayment = () => useTripChange(deleteTripPayment);
export const useConfirmTripPayment = () => useTripChange(confirmTripPayment);

function useSharedChange<Input extends { token: string }, Output>(
    mutationFn: (input: Input) => Promise<Output>,
    tripOf: (output: Output) => SharedTrip,
) {
    const client = useQueryClient();
    return useMutation<Output, Error, Input>({
        mutationFn,
        onSuccess: (output, input) => client.setQueryData(["shared-trip", input.token], tripOf(output)),
    });
}

export const useJoinSharedTrip = () => useSharedChange(joinSharedTrip, (joined) => joined.trip);
export const useSaveSharedExpense = () => useSharedChange(saveSharedExpense, (trip) => trip);
export const useDeleteSharedExpense = () => useSharedChange(deleteSharedExpense, (trip) => trip);
export const useAddSharedPayment = () => useSharedChange(addSharedPayment, (trip) => trip);
export const useDeleteSharedPayment = () => useSharedChange(deleteSharedPayment, (trip) => trip);
