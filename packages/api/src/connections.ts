import { api, apiError, fromJson } from "./client";

export type Connection = { id: string; name: string; connectedAt: string };

export type Connections = { url: string; connections: Connection[] };

export async function fetchConnections(): Promise<Connections> {
    const response = await api().connections.$get();
    if (!response.ok) throw await apiError(response);
    return fromJson(await response.json());
}

export async function removeConnection(id: string): Promise<void> {
    const response = await api().connections[":id"].$delete({ param: { id } });
    if (!response.ok) throw await apiError(response);
}
