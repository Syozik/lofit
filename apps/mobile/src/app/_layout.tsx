import "../mode";
import "../privacy";

import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { useFonts } from "expo-font";
import { useSession } from "@lofit/api";
import { useIsRestoring, useQueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import type { Theme } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ToastProvider } from "../components/Toast";
import { useMode } from "../mode";
import type { Mode } from "../mode";
import { CACHE_VERSION, createQueryClient, PERSIST_MAX_AGE_MS, persisterFor } from "../queryClient";
import { markSignedOut, useSignedOut } from "../connectivity";
import { claimCache, useRememberedSignIn } from "../signedIn";
import type { Colors } from "../theme";
import { useStyles, useTheme } from "../theme";

function AppStack({ open }: { open: boolean }) {
    const { colors } = useTheme();

    return (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
            <Stack.Protected guard={open}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="portfolio" />
                <Stack.Screen name="insights" />
            </Stack.Protected>
            <Stack.Protected guard={!open}>
                <Stack.Screen name="sign-in" />
            </Stack.Protected>
        </Stack>
    );
}

function AccountRoutes() {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const session = useSession();
    const known = session.isPending ? null : session.error ? null : Boolean(session.data);
    const remembered = useRememberedSignIn(known);
    const client = useQueryClient();
    const restoring = useIsRestoring();
    const userId = session.data?.user.id;

    const [claimed, setClaimed] = useState<string | null>(null);
    const signedOut = useSignedOut();
    const refetchSession = session.refetch;

    useEffect(() => {
        if (known === false) markSignedOut();
    }, [known]);

    useEffect(() => {
        if (signedOut) void refetchSession();
    }, [signedOut, refetchSession]);

    useEffect(() => {
        if (!userId || restoring) return;
        let current = true;
        void claimCache(client, userId)
            .catch(() => undefined)
            .then(() => {
                if (current) setClaimed(userId);
            });
        return () => {
            current = false;
        };
    }, [client, userId, restoring]);

    if (userId && claimed !== userId) {
        return (
            <View style={styles.splash}>
                <ActivityIndicator color={colors.accent} />
            </View>
        );
    }

    if (session.data || (remembered && (session.isPending || session.error))) return <AppStack open />;

    if (session.isPending || remembered === null) {
        return (
            <View style={styles.splash}>
                <ActivityIndicator color={colors.accent} />
            </View>
        );
    }

    return <AppStack open={false} />;
}

function Routes({ mode }: { mode: Mode }) {
    return mode === "guest" ? <AppStack open /> : <AccountRoutes />;
}

export default function RootLayout() {
    const { scheme, colors } = useTheme();
    const styles = useStyles(makeStyles);
    const mode = useMode();
    const client = useMemo(() => (mode ? createQueryClient(mode) : null), [mode]);
    const [fontsLoaded] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold });
    const navigationTheme = useMemo<Theme>(() => {
        const base = scheme === "dark" ? DarkTheme : DefaultTheme;
        return {
            ...base,
            colors: {
                ...base.colors,
                primary: colors.accent,
                background: colors.bg,
                card: colors.surface,
                text: colors.text,
                border: colors.divider,
                notification: colors.danger,
            },
        };
    }, [scheme, colors]);

    useEffect(() => {
        void SystemUI.setBackgroundColorAsync(colors.bg);
    }, [colors.bg]);

    return (
        <GestureHandlerRootView style={styles.root}>
            <SafeAreaProvider>
                <ThemeProvider value={navigationTheme}>
                    <ToastProvider>
                        <StatusBar style="auto" />
                        {mode && client && fontsLoaded ? (
                            <PersistQueryClientProvider
                                key={mode}
                                client={client}
                                persistOptions={{
                                    persister: persisterFor(mode),
                                    maxAge: PERSIST_MAX_AGE_MS,
                                    buster: CACHE_VERSION,
                                }}
                                onSuccess={() => void client.resumePausedMutations()}
                            >
                                <Routes mode={mode} />
                            </PersistQueryClientProvider>
                        ) : (
                            <View style={styles.splash} />
                        )}
                    </ToastProvider>
                </ThemeProvider>
            </SafeAreaProvider>
        </GestureHandlerRootView>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        root: { flex: 1, backgroundColor: colors.bg },
        splash: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
    });
