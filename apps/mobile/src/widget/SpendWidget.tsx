import { periodOf } from "@lofit/domain";
import { monthName } from "@lofit/view";
import { FlexWidget, TextWidget } from "react-native-android-widget";
import type { ColorProp, WidgetRepresentation } from "react-native-android-widget";
import { fonts, palettes } from "../theme";
import type { Colors, Scheme } from "../theme";
import type { WidgetSnapshot } from "./snapshot";

export const SPEND_WIDGET = "Spend";

const ADD_URI = "lofit://add?kind=";
const CHART_HEIGHT = 30;
const BUTTON = 40;

type Tones = Record<keyof Colors, ColorProp>;

function Bars({ months, colors }: { months: readonly number[]; colors: Tones }) {
    const peak = Math.max(1, ...months);
    return (
        <FlexWidget style={{ height: CHART_HEIGHT, flexDirection: "row", alignItems: "flex-end", flexGap: 3, marginRight: 14 }}>
            {months.map((value, index) => (
                <FlexWidget
                    key={index}
                    style={{
                        width: 6,
                        height: value > 0 ? Math.max(3, Math.round((value / peak) * CHART_HEIGHT)) : 2,
                        borderTopLeftRadius: 2,
                        borderTopRightRadius: 2,
                        backgroundColor: index === months.length - 1 ? colors.accent : colors.chip,
                    }}
                />
            ))}
        </FlexWidget>
    );
}

function Progress({ pct, over, colors }: { pct: number; over: boolean; colors: Tones }) {
    return (
        <FlexWidget style={{ width: "match_parent", height: 3, flexDirection: "row", borderRadius: 2, backgroundColor: colors.chip, marginTop: 5 }}>
            {pct > 0 ? (
                <FlexWidget style={{ flex: pct, height: 3, borderRadius: 2, backgroundColor: over ? colors.danger : colors.accent }} />
            ) : null}
            {pct < 100 ? <FlexWidget style={{ flex: 100 - pct, height: 3 }} /> : null}
        </FlexWidget>
    );
}

function Round({ kind, label, sign, fill, ink, gap = 0 }: { kind: string; label: string; sign: string; fill: ColorProp; ink: ColorProp; gap?: number }) {
    return (
        <FlexWidget
            clickAction="OPEN_URI"
            clickActionData={{ uri: `${ADD_URI}${kind}` }}
            accessibilityLabel={label}
            style={{
                width: BUTTON,
                height: BUTTON,
                marginLeft: gap,
                borderRadius: BUTTON / 2,
                backgroundColor: fill,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <TextWidget text={sign} style={{ fontFamily: fonts.medium, fontSize: 22, color: ink }} />
        </FlexWidget>
    );
}

function Face({ snapshot, scheme }: { snapshot: WidgetSnapshot | null; scheme: Scheme }) {
    const colors = palettes[scheme] as Tones;
    const period = periodOf(new Date().toISOString());
    const fresh = snapshot?.period === period ? snapshot : null;

    return (
        <FlexWidget
            clickAction="OPEN_APP"
            style={{
                width: "match_parent",
                height: "match_parent",
                paddingHorizontal: 16,
                borderRadius: 24,
                backgroundColor: colors.surface,
                flexDirection: "row",
                alignItems: "center",
            }}
        >
            <FlexWidget style={{ flex: 1, marginRight: 14 }}>
                <TextWidget
                    text={monthName(period, "long").toUpperCase()}
                    style={{ fontFamily: fonts.medium, fontSize: 10, letterSpacing: 0.1, color: colors.muted }}
                />
                <FlexWidget style={{ flexDirection: "row", alignItems: "flex-end" }}>
                    <TextWidget
                        text={fresh ? fresh.spent : "Open lofit"}
                        maxLines={1}
                        style={{ fontFamily: fonts.medium, fontSize: fresh ? 20 : 15, color: fresh ? colors.text : colors.quiet }}
                    />
                    {fresh?.budget ? (
                        <TextWidget
                            text={`  of ${fresh.budget}`}
                            maxLines={1}
                            style={{ fontFamily: fonts.regular, fontSize: 11, color: colors.muted, marginBottom: 3 }}
                        />
                    ) : null}
                </FlexWidget>
                {fresh?.pct !== undefined ? <Progress pct={fresh.pct} over={fresh.over === true} colors={colors} /> : null}
            </FlexWidget>

            {fresh && fresh.months.some((value) => value > 0) ? <Bars months={fresh.months} colors={colors} /> : null}

            <FlexWidget style={{ flexDirection: "row" }}>
                <Round kind="expense" label="Log an expense" sign="−" fill={colors.accent} ink={colors.onAccent} />
                <Round kind="income" label="Log income" sign="+" fill={colors.accentSoft} ink={colors.accentInk} gap={12} />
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
