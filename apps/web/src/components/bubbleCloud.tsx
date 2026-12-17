import type { PortfolioAnalyzerState } from "@lofit/api";
import { formatMoney } from "@lofit/domain";
import {
    bubbleInverted,
    bubbleLabelOpacity,
    bubbleOpacity,
    bubbleStrength,
    bubbleStrong,
    packBubbles,
    signedPercent,
} from "@lofit/view";
import type { CSSProperties } from "react";
import { seriesColor } from "./indexChart";

const WIDTH = 360;
const HEIGHT = 250;
const PAD = 5;

export function BubbleCloud({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const movers = analyzer.movers;
    const total = movers.reduce((sum, mover) => sum + mover.value, 0);
    const bubbles = packBubbles(
        movers.map((mover) => ({ key: mover.symbol, value: mover.value })),
        WIDTH - PAD * 2,
        HEIGHT - PAD * 2,
    );
    const bySymbol = new Map(movers.map((mover) => [mover.symbol, mover]));
    const moves = movers.map((mover) => mover.pct);

    return (
        <svg className="bubbles" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="Holdings by value">
            {bubbles.map((bubble) => {
                const mover = bySymbol.get(bubble.key);
                if (!mover) return null;

                const opacity = bubbleOpacity(bubble, bubbles);
                const label = bubbleLabelOpacity(opacity);
                const strength = bubbleStrength(mover.pct, moves);
                const slot = analyzer.slots.indexOf(mover.symbol);
                const picked = slot >= 0;
                const locked = mover.pct === null || (analyzer.full && !picked);
                const size = Math.max(9, Math.min(19, bubble.r / 2.5));
                const roomy = bubble.r >= 24;
                const share = total === 0 ? 0 : Math.round((mover.value / total) * 100);
                const move = mover.pct === null ? "no market price" : signedPercent(mover.pct);
                const toggle = () => !locked && analyzer.toggle(mover.symbol);

                return (
                    <g
                        key={bubble.key}
                        className={`bubble ${(mover.pct ?? -1) < 0 ? "down" : ""} ${locked ? "locked" : ""} ${bubbleInverted(opacity) ? "solid" : ""} ${bubbleStrong(strength) ? "strong" : ""}`}
                        style={{ "--bubble-mix": `${Math.round(strength * 100)}%` } as CSSProperties}
                        transform={`translate(${bubble.x + PAD} ${bubble.y + PAD})`}
                        role="checkbox"
                        aria-checked={picked}
                        aria-disabled={locked}
                        aria-label={`${mover.name}, ${share}% of holdings, ${move}`}
                        tabIndex={locked ? -1 : 0}
                        onClick={toggle}
                        onKeyDown={(event) => {
                            if (event.key !== " " && event.key !== "Enter") return;
                            event.preventDefault();
                            toggle();
                        }}
                    >
                        <title>{`${mover.name} · ${formatMoney(mover.value)} · ${share}% · ${move}`}</title>
                        <circle r={bubble.r - 0.5} fillOpacity={opacity} />
                        {picked && (
                            <circle className="bubble-ring" r={bubble.r - 1.25} style={{ stroke: seriesColor(slot) }} />
                        )}
                        {bubble.r >= 13 && (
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
