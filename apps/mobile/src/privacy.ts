import { setAmountsHidden } from "@lofit/domain";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const KEY = "lofit-hide-amounts";

let hidden = false;
const listeners = new Set<() => void>();

function apply(next: boolean): void {
    hidden = next;
    setAmountsHidden(next);
    listeners.forEach((listener) => listener());
}

const restored = AsyncStorage.getItem(KEY)
    .catch(() => null)
    .then((stored) => {
        if (stored === "1") apply(true);
    });

export function restoredPrivacy(): Promise<void> {
    return restored;
}

export async function toggleAmountsHidden(): Promise<void> {
    apply(!hidden);
    if (hidden) await AsyncStorage.setItem(KEY, "1");
    else await AsyncStorage.removeItem(KEY);
}

export function useAmountsHidden(): boolean {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => hidden,
    );
}
