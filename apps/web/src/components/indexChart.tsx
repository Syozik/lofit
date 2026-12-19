import {
    linePath,
    lineScale,
    nearest,
    percentTick,
    signedPercent,
    timeFormats,
    timeTicks,
    valueTicks,
} from "@lofit/view";
import type { ChartSeries, LinePoint } from "@lofit/view";
import { useState } from "react";
import type { PointerEvent } from "react";

const WIDTH = 320;
const HEIGHT = 132;

export function seriesColor(slot: number): string {
    return `var(--series-${slot + 1})`;
}

type Props = {
    label: string;
    points: readonly LinePoint[];
    series?: readonly ChartSeries[];
    guide?: { name: string; points: readonly LinePoint[] } | undefined;
    zero: number;
};

export function IndexChart({ label, points, series = [], guide, zero }: Props) {
    const [hover, setHover] = useState<number | null>(null);
    const others = [...series, ...(guide ? [guide] : [])].flatMap((line) => line.points.map((point) => point.value));
    const scale = lineScale(points, [...others, zero], WIDTH, HEIGHT);
    const { x, y, at, bottom, top, duration } = scale;
    const line = linePath(points, scale);

    const { ticks, step } = valueTicks(bottom, top);
    const formatTick = percentTick(step);
    const time = timeFormats(duration);
    const times = timeTicks(scale);

    const focus = hover === null ? undefined : points[hover];
    const focusX = focus ? (x(focus.t) / WIDTH) * 100 : 0;
    const rows =
        hover === null || !focus
            ? []
            : [
                  { name: label, color: "var(--color-accent)", value: focus.value },
                  ...(guide?.points[hover]
                      ? [{ name: guide.name, color: "var(--color-neutral-500)", value: guide.points[hover].value }]
                      : []),
                  ...series.flatMap((entry) => {
                      const point = entry.points.find((other) => other.t === focus.t);
                      return point ? [{ name: entry.symbol, color: seriesColor(entry.slot), value: point.value }] : [];
                  }),
              ];

    function track(event: PointerEvent<HTMLDivElement>) {
        const box = event.currentTarget.getBoundingClientRect();
        const fraction = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
        setHover(nearest(points, at(fraction)));
    }

    return (
        <>
            <div
                className="price-plot"
                onPointerMove={track}
                onPointerDown={track}
                onPointerLeave={() => setHover(null)}
                onPointerCancel={() => setHover(null)}
            >
                <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden>
                    {ticks.map((tick) => (
                        <line key={tick} className="price-grid" x1={0} x2={WIDTH} y1={y(tick)} y2={y(tick)} />
                    ))}
                    <line className="index-zero" x1={0} x2={WIDTH} y1={y(zero)} y2={y(zero)} />
                    {guide && <path className="price-guide" d={linePath(guide.points, scale)} />}
                    {series.map((entry) => (
                        <path
                            key={entry.symbol}
                            className="index-series"
                            style={{ stroke: seriesColor(entry.slot) }}
                            d={linePath(entry.points, scale)}
                        />
                    ))}
                    <path className="price-line" d={line} />
                    {focus && (
                        <line className="price-cross" x1={x(focus.t)} x2={x(focus.t)} y1={0} y2={HEIGHT} />
                    )}
                </svg>

                {ticks.map((tick) => (
                    <span key={tick} className="price-tick" style={{ top: `${(y(tick) / HEIGHT) * 100}%` }}>
                        {formatTick(tick - zero)}
                    </span>
                ))}

                {focus &&
                    rows.map((row) => (
                        <span
                            key={row.name}
                            className="price-dot"
                            style={{
                                left: `${focusX}%`,
                                top: `${(y(row.value) / HEIGHT) * 100}%`,
                                background: row.color,
                            }}
                        />
                    ))}

                {focus && (
                    <span
                        className={`price-tip index-tip ${focusX < 30 ? "start" : focusX > 70 ? "end" : ""}`}
                        style={{ left: `${focusX}%` }}
                    >
                        <span>{time.full(focus.t)}</span>
                        {rows.map((row) => (
                            <span key={row.name} className="index-tip-row">
                                <i className="index-key" style={{ background: row.color }} />
                                <span>{row.name}</span>
                                <strong>{signedPercent(row.value - zero)}</strong>
                            </span>
                        ))}
                    </span>
                )}
            </div>

            <div className="price-axis">
                {times.map((tick) => (
                    <span key={tick.t} style={{ left: `${tick.fraction * 100}%` }}>
                        {tick.label}
                    </span>
                ))}
            </div>
        </>
    );
}
