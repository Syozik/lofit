import type { WidgetTaskHandlerProps } from "react-native-android-widget";
import { readSnapshot } from "./snapshot";
import { spendWidget } from "./SpendWidget";

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
    if (props.widgetAction === "WIDGET_DELETED" || props.widgetAction === "WIDGET_CLICK") return;
    props.renderWidget(spendWidget(await readSnapshot()));
}
