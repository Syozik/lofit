import { setAmountsHidden } from "@lofit/domain";
import { useSyncExternalStore } from "react";

const KEY = "lofit-hide-amounts";
const listeners = new Set<() => void>();

function read(): boolean {
    try {
        return localStorage.getItem(KEY) === "1";
    } catch {
        return false;
    }
}

let hidden = read();
setAmountsHidden(hidden);

export function toggleAmountsHidden(): void {
    hidden = !hidden;
    setAmountsHidden(hidden);
    try {
        if (hidden) localStorage.setItem(KEY, "1");
        else localStorage.removeItem(KEY);
    } catch (error) {
        console.warn("Could not remember hidden amounts", error);
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useAmountsHidden(): boolean {
    return useSyncExternalStore(subscribe, () => hidden);
}
