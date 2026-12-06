import type { Transaction } from "@lofit/domain";
import { createContext, useContext } from "react";

export type NewKind = "expense" | "income";

export type OpenEntry = (entry?: Transaction, kind?: NewKind) => void;

export const EntryContext = createContext<OpenEntry>(() => {});

export function useOpenEntry(): OpenEntry {
    return useContext(EntryContext);
}
