import AsyncStorage from "@react-native-async-storage/async-storage";
import { Info, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "../theme";
import { fonts, radius, useStyles, useTheme } from "../theme";

export function Hint({ id, text }: { id: string; text: string }) {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const key = `lofit-hint-${id}`;
    const [hidden, setHidden] = useState<boolean | null>(null);

    useEffect(() => {
        AsyncStorage.getItem(key)
            .catch(() => null)
            .then((stored) => setHidden(stored === "1"));
    }, [key]);

    if (hidden !== false) return null;

    const dismiss = () => {
        setHidden(true);
        AsyncStorage.setItem(key, "1").catch((error: unknown) =>
            console.warn("Could not remember the dismissed hint", error),
        );
    };

    return (
        <View style={styles.hint} accessibilityRole="text">
            <Info size={15} strokeWidth={1.5} color={colors.accent} style={styles.icon} />
            <Text style={styles.text}>{text}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Hide this tip" hitSlop={12} onPress={dismiss}>
                <X size={15} strokeWidth={1.5} color={colors.muted} />
            </Pressable>
        </View>
    );
}

const makeStyles = (colors: Colors) =>
    StyleSheet.create({
        hint: {
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 8,
            padding: 10,
            borderRadius: radius.sm,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.divider,
        },
        icon: { marginTop: 1 },
        text: { flex: 1, fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, color: colors.muted },
    });
