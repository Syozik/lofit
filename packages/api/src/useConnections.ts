import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchConnections, removeConnection } from "./connections";

export function useConnections() {
    return useQuery({ queryKey: ["connections"], queryFn: fetchConnections });
}

export function useRemoveConnection() {
    const client = useQueryClient();
    return useMutation<void, Error, string>({
        mutationFn: removeConnection,
        onSuccess: () => client.invalidateQueries({ queryKey: ["connections"] }),
    });
}
