import type { PortfolioAnalyzerState } from "@lofit/api";
import { formatMoney } from "@lofit/domain";
import {
    bubbleInverted,
    bubbleLabelOpacity,
    bubbleOpacity,
    bubbleStrength,
    bubbleStrong,
    NO_ZOOM,
    packBubbles,
    panBy,
    signedPercent,
    zoomBy,
} from "@lofit/view";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { seriesColor } from "./indexChart";

const WIDTH = 360;
const HEIGHT = 250;
const PAD = 5;

const WHEEL_SPEED = 0.01;

type Point = { x: number; y: number };

export function BubbleCloud({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const [zoom, setZoom] = useState(NO_ZOOM);
    const frame = useRef<SVGSVGElement>(null);
    const fingers = useRef(new Map<number, Point>());
    const movers = analyzer.movers;
    const total = movers.reduce((sum, mover) => sum + mover.value, 0);
    const bubbles = packBubbles(
        movers.map((mover) => ({ key: mover.symbol, value: mover.value })),
        WIDTH - PAD * 2,
        HEIGHT - PAD * 2,
    );
    const bySymbol = new Map(movers.map((mover) => [mover.symbol, mover]));
    const moves = movers.map((mover) => mover.pct);

    const locate = (event: { clientX: number; clientY: number }): Point => {
        const box = frame.current?.getBoundingClientRect();
        if (!box || box.width === 0) return { x: 0, y: 0 };
        const unit = WIDTH / box.width;
        return {
            x: (event.clientX - box.left) * unit,
            y: (event.clientY - box.top) * unit,
        };
    };

    useEffect(() => {
        const svg = frame.current;
        if (!svg) return;
        const wheel = (event: WheelEvent) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            const at = locate(event);
            setZoom((now) => zoomBy(now, Math.exp(-event.deltaY * WHEEL_SPEED), at.x, at.y, WIDTH, HEIGHT));
        };
        svg.addEventListener("wheel", wheel, { passive: false });
        return () => svg.removeEventListener("wheel", wheel);
    }, []);

    const press = (event: PointerEvent<SVGSVGElement>) => {
        fingers.current.set(event.pointerId, locate(event));
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const drag = (event: PointerEvent<SVGSVGElement>) => {
        const held = fingers.current;
        const before = held.get(event.pointerId);
        if (!before) return;
        const after = locate(event);
        const other = [...held].find(([id]) => id !== event.pointerId)?.[1];
        held.set(event.pointerId, after);

        if (!other) {
            setZoom((now) => panBy(now, after.x - before.x, after.y - before.y, WIDTH, HEIGHT));
            return;
        }
        const spread = Math.hypot(before.x - other.x, before.y - other.y);
        const factor = spread === 0 ? 1 : Math.hypot(after.x - other.x, after.y - other.y) / spread;
        const midX = (after.x + other.x) / 2;
        const midY = (after.y + other.y) / 2;
        setZoom((now) =>
            zoomBy(
                panBy(now, (after.x - before.x) / 2, (after.y - before.y) / 2, WIDTH, HEIGHT),
                factor,
                midX,
                midY,
                WIDTH,
                HEIGHT,
            ),
        );
    };

    const release = (event: PointerEvent<SVGSVGElement>) => {
        fingers.current.delete(event.pointerId);
    };

    return (
        <svg
            ref={frame}
            className={`bubbles ${zoom.scale > 1 ? "zoomed" : ""}`}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="group"
            aria-label="Holdings by value"
            onPointerDown={press}
            onPointerMove={drag}
            onPointerUp={release}
            onPointerCancel={release}
        >
            {bubbles.map((bubble) => {
                const mover = bySymbol.get(bubble.key);
                if (!mover) return null;

                const opacity = bubbleOpacity(bubble, bubbles);
                const label = bubbleLabelOpacity(opacity);
                const strength = bubbleStrength(mover.pct, moves);
                const slot = analyzer.slots.indexOf(mover.symbol);
                const r = bubble.r * zoom.scale;
                const size = Math.max(9, Math.min(19, r / 2.5));
                const roomy = r >= 24;
                const share = total === 0 ? 0 : Math.round((mover.value / total) * 100);
                const move = mover.pct === null ? "no market price" : signedPercent(mover.pct);

                return (
                    <g
                        key={bubble.key}
                        className={`bubble ${(mover.pct ?? -1) < 0 ? "down" : ""} ${bubbleInverted(opacity) ? "solid" : ""} ${bubbleStrong(strength) ? "strong" : ""}`}
                        style={
                            {
                                "--bubble-mix": `${Math.round(strength * 100)}%`,
                            } as CSSProperties
                        }
                        transform={`translate(${(bubble.x + PAD) * zoom.scale + zoom.x} ${(bubble.y + PAD) * zoom.scale + zoom.y})`}
                        aria-label={`${mover.name}, ${share}% of holdings, ${move}`}
                    >
                        <title>{`${mover.name} · ${formatMoney(mover.value)} · ${share}% · ${move}`}</title>
                        <circle r={r - 0.5} fillOpacity={opacity} />
                        {slot >= 0 && (
                            <circle className="bubble-ring" r={r - 1.25} style={{ stroke: seriesColor(slot) }} />
                        )}
                        {r >= 13 && (
                            <text
                                className="bubble-name"
                                y={roomy ? -1 : size / 3}
                                fontSize={roomy ? size : 8.5}
                                fillOpacity={label}
                            >
                                {mover.symbol}
                            </text>
                        )}
                        {roomy && mover.pct !== null && (
                            <text
                                className="bubble-move"
                                y={size * 0.95}
                                fontSize={Math.max(8.5, size * 0.62)}
                                fillOpacity={label * 0.8}
                            >
                                {move}
                            </text>
                        )}
                    </g>
                );
            })}
        </svg>
    );
}
