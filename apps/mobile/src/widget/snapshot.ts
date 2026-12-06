import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "lofit-widget";

export type WidgetSnapshot = {
    period: string;
    spent: string;
    budget?: string;
};

export async function readSnapshot(): Promise<WidgetSnapshot | null> {
    try {
        const stored = await AsyncStorage.getItem(KEY);
        return stored ? (JSON.parse(stored) as WidgetSnapshot) : null;
    } catch {
        return null;
    }
}

export async function writeSnapshot(snapshot: WidgetSnapshot | null): Promise<void> {
    if (snapshot) await AsyncStorage.setItem(KEY, JSON.stringify(snapshot));
    else await AsyncStorage.removeItem(KEY);
}
