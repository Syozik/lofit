import { signOut } from "@lofit/api";
import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, LogOut, Settings } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useOnline } from "../connectivity";
import { useGuest } from "../mode";
import { toggleAmountsHidden, useAmountsHidden } from "../privacy";
import { forgetCache } from "../queryClient";
import { forgetSignIn } from "../signedIn";
import type { Colors } from "../theme";
import { fonts, useStyles, useTheme } from "../theme";
import { EraseSheet } from "./EraseSheet";
import { SettingsSheet } from "./SettingsSheet";
import { useToast } from "./Toast";

function syncLabel(online: boolean, waiting: number): string {
    if (!online) return waiting > 0 ? `${waiting} to sync` : "";
    return waiting > 0 ? `Syncing ${waiting}` : "";
}

function SettingsButton() {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const [open, setOpen] = useState(false);
    const hidden = useAmountsHidden();
    const HideIcon = hidden ? EyeOff : Eye;

    return (
        <>
            <Pressable
                accessibilityLabel={hidden ? "Show amounts" : "Hide amounts"}
                hitSlop={10}
                onPress={() => void toggleAmountsHidden()}
                style={styles.action}
            >
                <HideIcon size={16} strokeWidth={1.5} color={colors.quiet} />
            </Pressable>
            <Pressable
                accessibilityLabel="Settings"
                hitSlop={10}
                onPress={() => setOpen(true)}
                style={styles.signOut}
            >
                <Settings size={16} strokeWidth={1.5} color={colors.quiet} />
            </Pressable>
            {open && <SettingsSheet onClose={() => setOpen(false)} />}
        </>
    );
}

function GuestHeader() {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const [leaving, setLeaving] = useState(false);

    return (
        <View style={styles.header}>
            <Text style={styles.wordmark}>lofit</Text>
            <View
                accessibilityLabel="Stored on this phone"
                style={[styles.indicator, { backgroundColor: colors.subtle }]}
            />
            <SettingsButton />
            <Pressable
                accessibilityLabel="Sign out"
                hitSlop={10}
                onPress={() => setLeaving(true)}
                style={styles.signOut}
            >
                <LogOut size={16} strokeWidth={1.5} color={colors.quiet} />
            </Pressable>
            {leaving && <EraseSheet onClose={() => setLeaving(false)} />}
        </View>
    );
}

function AccountHeader() {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const client = useQueryClient();
    const online = useOnline();
    const waiting = useMutationState({ filters: { status: "pending" } }).length;
    const show = useToast();
    const label = syncLabel(online, waiting);

    function leave() {
        if (!online) {
            show("Signing out needs a connection");
            return;
        }
        if (waiting === 0) {
            void signOutNow();
            return;
        }
        Alert.alert(
            "Changes still syncing",
            `${waiting} ${waiting === 1 ? "change hasn't" : "changes haven't"} reached the server yet. Signing out now discards ${waiting === 1 ? "it" : "them"}.`,
            [
                { text: "Wait", style: "cancel" },
                { text: "Sign out anyway", style: "destructive", onPress: () => void signOutNow() },
            ],
        );
    }

    async function signOutNow() {
        await signOut();
        await forgetSignIn();
        await forgetCache(client, "account");
    }

    return (
        <View style={styles.header}>
            <Text style={styles.wordmark}>lofit</Text>
            <View
                accessibilityLabel={online ? "Online" : "Offline"}
                style={[
                    styles.indicator,
                    { backgroundColor: online ? colors.accent : colors.subtle },
                ]}
            />
            {label && <Text style={styles.status}>{label}</Text>}
            <SettingsButton />
            <Pressable
                accessibilityLabel="Sign out"
                hitSlop={10}
                onPress={leave}
                style={styles.signOut}
            >
                <LogOut size={16} strokeWidth={1.5} color={colors.quiet} />
            </Pressable>
        </View>
    );
}

export function AppHeader() {
    return useGuest() ? <GuestHeader /> : <AccountHeader />;
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        header: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 10 },
        indicator: { width: 5, height: 5, borderRadius: 2.5, marginTop: 2 },
        wordmark: { fontFamily: fonts.semibold, fontSize: 20, color: colors.text, letterSpacing: -0.4 },
        status: { marginLeft: 6, marginTop: 2, fontFamily: fonts.regular, fontSize: 11, color: colors.muted },
        action: { marginLeft: "auto", padding: 6 },
        signOut: { padding: 6 },
    });
