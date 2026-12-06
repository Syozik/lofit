import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";
import { useOpenEntry } from "../../context/entry";

export default function Add() {
    const { kind } = useLocalSearchParams<{ kind?: string }>();
    const router = useRouter();
    const openEntry = useOpenEntry();

    useFocusEffect(
        useCallback(() => {
            openEntry(undefined, kind === "income" ? "income" : "expense");
            router.replace("/");
        }, [kind, openEntry, router]),
    );

    return null;
}
