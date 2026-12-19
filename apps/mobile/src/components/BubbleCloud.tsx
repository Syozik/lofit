import type { PortfolioAnalyzerState } from "@lofit/api";
import {
    bubbleInverted,
    bubbleLabelOpacity,
    bubbleOpacity,
    bubbleStrength,
    bubbleStrong,
    mixHex,
    NO_ZOOM,
    packBubbles,
    panBy,
    signedPercent,
    zoomBy,
} from "@lofit/view";
import type { Zoom } from "@lofit/view";
import { useRef, useState } from "react";
import { View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Circle, G, Text as SvgText } from "react-native-svg";
import { fonts, useTheme } from "../theme";

const HEIGHT = 250;
const MAX_WIDTH = 320;

export function BubbleCloud({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const { scheme, colors, tokenColor, seriesColor } = useTheme();
    const [width, setWidth] = useState(0);
    const movers = analyzer.movers;
    const total = movers.reduce((sum, mover) => sum + mover.value, 0);
    const bySymbol = new Map(movers.map((mover) => [mover.symbol, mover]));
    const moves = movers.map((mover) => mover.pct);
    const zero = colors.subtle;
    const span = Math.min(width, MAX_WIDTH);
    const bubbles = packBubbles(
        movers.map((mover) => ({ key: mover.symbol, value: mover.value })),
        span,
        HEIGHT,
    );

    const [zoom, setZoom] = useState(NO_ZOOM);
    const live = useRef(zoom);
    const last = useRef({ scale: 1, x: 0, y: 0 });
    const apply = (next: Zoom) => {
        live.current = next;
        setZoom(next);
    };

    const pinch = Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => {
            last.current.scale = 1;
        })
        .onUpdate((event) => {
            const factor = event.scale / last.current.scale;
            last.current.scale = event.scale;
            apply(zoomBy(live.current, factor, event.focalX, event.focalY, span, HEIGHT));
        });
    const pan = Gesture.Pan()
        .runOnJS(true)
        .enabled(zoom.scale > 1)
        .onStart(() => {
            last.current.x = 0;
            last.current.y = 0;
        })
        .onUpdate((event) => {
            const dx = event.translationX - last.current.x;
            const dy = event.translationY - last.current.y;
            last.current.x = event.translationX;
            last.current.y = event.translationY;
            apply(panBy(live.current, dx, dy, span, HEIGHT));
        });

    return (
        <View
            style={{ height: HEIGHT, alignItems: "center" }}
            onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        >
            {width > 0 && (
                <GestureDetector gesture={Gesture.Simultaneous(pinch, pan)}>
                    <View style={{ width: span, height: HEIGHT, overflow: "hidden" }}>
                        <Svg width={span} height={HEIGHT}>
                            {bubbles.map((bubble) => {
                                const mover = bySymbol.get(bubble.key);
                                if (!mover) return null;

                                const slot = analyzer.slots.indexOf(mover.symbol);
                                const r = bubble.r * zoom.scale;
                                const opacity = bubbleOpacity(bubble, bubbles);
                                const label = bubbleLabelOpacity(opacity);
                                const down = (mover.pct ?? -1) < 0;
                                const strength = bubbleStrength(mover.pct, moves);
                                const pole = down
                                    ? colors.danger
                                    : tokenColor(scheme === "dark" ? "accent-400" : "accent-600");
                                const fill = mixHex(zero, pole, strength);
                                const inverted = scheme === "dark" || (down && bubbleStrong(strength));
                                const ink = bubbleInverted(opacity) && inverted ? colors.surface : colors.text;
                                const size = Math.max(9, Math.min(19, r / 2.5));
                                const roomy = r >= 24;
                                const share = total === 0 ? 0 : Math.round((mover.value / total) * 100);
                                const move = mover.pct === null ? "no market price" : signedPercent(mover.pct);

                                return (
                                    <G
                                        key={bubble.key}
                                        x={bubble.x * zoom.scale + zoom.x}
                                        y={bubble.y * zoom.scale + zoom.y}
                                        accessible
                                        accessibilityLabel={`${mover.name}, ${share}% of holdings, ${move}`}
                                    >
                                        <Circle
                                            r={r - 0.5}
                                            fill={fill}
                                            fillOpacity={opacity}
                                            stroke={fill}
                                            strokeOpacity={0.45}
                                            strokeWidth={1}
                                        />
                                        {slot >= 0 && (
                                            <Circle
                                                r={r - 1.25}
                                                fill="none"
                                                stroke={seriesColor(slot)}
                                                strokeWidth={1.5}
                                            />
                                        )}
                                        {r >= 13 && (
                                            <SvgText
                                                y={roomy ? -1 : size / 3}
                                                fontSize={roomy ? size : 8.5}
                                                fontFamily={fonts.semibold}
                                                fill={ink}
                                                fillOpacity={label}
                                                textAnchor="middle"
                                            >
                                                {mover.symbol}
                                            </SvgText>
                                        )}
                                        {roomy && mover.pct !== null && (
                                            <SvgText
                                                y={size * 0.95}
                                                fontSize={Math.max(8.5, size * 0.62)}
                                                fontFamily={fonts.regular}
                                                fill={ink}
                                                fillOpacity={label * 0.8}
                                                textAnchor="middle"
                                            >
                                                {move}
                                            </SvgText>
                                        )}
                                    </G>
                                );
                            })}
                        </Svg>
                    </View>
                </GestureDetector>
            )}
        </View>
    );
}
