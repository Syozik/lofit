import { periodOf } from "@lofit/domain";
import { monthName } from "@lofit/view";
import { FlexWidget, TextWidget } from "react-native-android-widget";
import type { ColorProp, WidgetRepresentation } from "react-native-android-widget";
import { fonts, palettes } from "../theme";
import type { Colors, Scheme } from "../theme";
import type { WidgetSnapshot } from "./snapshot";

export const SPEND_WIDGET = "Spend";

const ADD_URI = "lofit://add?kind=";

function Face({ snapshot, scheme }: { snapshot: WidgetSnapshot | null; scheme: Scheme }) {
    const colors = palettes[scheme] as Record<keyof Colors, ColorProp>;
    const period = periodOf(new Date().toISOString());
    const fresh = snapshot?.period === period ? snapshot : null;

    return (
        <FlexWidget
            clickAction="OPEN_APP"
            style={{
                width: "match_parent",
                height: "match_parent",
                padding: 14,
                borderRadius: 22,
                backgroundColor: colors.surface,
                justifyContent: "space-between",
            }}
        >
            <FlexWidget style={{ width: "match_parent", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <TextWidget text="lofit" style={{ fontFamily: fonts.semibold, fontSize: 13, color: colors.accent }} />
                <TextWidget text={monthName(period, "long")} style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted }} />
            </FlexWidget>

            <FlexWidget style={{ width: "match_parent", flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}>
                <TextWidget
                    text={fresh ? `${fresh.spent} spent` : "Open lofit to refresh"}
                    maxLines={1}
                    style={{ fontFamily: fonts.medium, fontSize: fresh ? 20 : 14, color: fresh ? colors.text : colors.quiet }}
                />
                {fresh?.budget ? (
                    <TextWidget text={`of ${fresh.budget}`} style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted }} />
                ) : null}
            </FlexWidget>

            <FlexWidget style={{ width: "match_parent", flexDirection: "row", flexGap: 8 }}>
                <FlexWidget
                    clickAction="OPEN_URI"
                    clickActionData={{ uri: `${ADD_URI}expense` }}
                    accessibilityLabel="Log an expense"
                    style={{
                        flex: 1,
                        height: 40,
                        borderRadius: 12,
                        backgroundColor: colors.accent,
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                >
                    <TextWidget text="− Expense" style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.onAccent }} />
                </FlexWidget>
                <FlexWidget
                    clickAction="OPEN_URI"
                    clickActionData={{ uri: `${ADD_URI}income` }}
                    accessibilityLabel="Log income"
                    style={{
                        flex: 1,
                        height: 40,
                        borderRadius: 12,
                        backgroundColor: colors.accentSoft,
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                >
                    <TextWidget text="+ Income" style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.accentInk }} />
                </FlexWidget>
            </FlexWidget>
        </FlexWidget>
    );
}

export function spendWidget(snapshot: WidgetSnapshot | null): WidgetRepresentation {
    return {
        light: <Face snapshot={snapshot} scheme="light" />,
        dark: <Face snapshot={snapshot} scheme="dark" />,
    };
}
