import { INITIAL_ANALYZER, useHoldings, usePortfolioAnalyzer } from "@lofit/api";
import type { PortfolioAnalyzerState } from "@lofit/api";
import {
    addCents,
    ALLOCATION_KEYS,
    ALLOCATION_LABELS,
    cents,
    currencySymbol,
    formatAmount,
    holdingValue,
    MAX_INSIGHT_SYMBOLS,
    MOVER_BASES,
    MOVER_BASIS_LABELS,
} from "@lofit/domain";
import type { AllocationKey, Holding, Mover, MoverOrder } from "@lofit/domain";
import {
    barFrame,
    barSpan,
    dayFormat,
    moverMeasure,
    performanceChart,
    periodLabel,
    signedAmount,
    signedPercent,
    signedWholeMoney,
} from "@lofit/view";
import type { BarFrame } from "@lofit/view";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { BubbleCloud } from "./bubbleCloud";
import { Hint } from "./hint";
import { IndexChart, seriesColor } from "./indexChart";
import { InsightCard } from "./insightCard";
import { useNavigate } from "../navigation";
import { PastInsights } from "./pastInsights";
import { Allocation } from "./portfolioChart";
import { RangePicker } from "./rangePicker";

const ORDERS: readonly MoverOrder[] = ["pct", "amount"];

const ORDER_LABELS: Record<MoverOrder, string> = { pct: "Percent", amount: "Amount" };

type SwitchProps<Option extends string> = {
    name: string;
    options: readonly Option[];
    labels: Record<Option, string>;
    value: Option;
    onChange: (option: Option) => void;
};

function Switch<Option extends string>({ name, options, labels, value, onChange }: SwitchProps<Option>) {
    return (
        <div className="seg chart-modes">
            {options.map((option) => (
                <label key={option} className="seg-opt">
                    <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
                    {labels[option]}
                </label>
            ))}
        </div>
    );
}

function Waiting({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    return (
        <div className="price-chart price-pending">
            {analyzer.failed ? "Could not load prices" : "Loading prices…"}
        </div>
    );
}

function ChartPanel({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const analysis = analyzer.analysis;
    const chart = analysis && performanceChart(analysis, analyzer.slots);

    return (
        <div className="section panel pf-chart">
            <div className="chart-head">
                <span className="kicker">Performance</span>
            </div>

            {!analysis || !chart ? (
                <Waiting analyzer={analyzer} />
            ) : analysis.days.length < 3 ? (
                <div className="price-chart price-pending">One session is too short to chart</div>
            ) : (
                <div className="price-chart">
                    <IndexChart
                        label="Portfolio"
                        points={chart.portfolio}
                        series={chart.series}
                        guide={chart.benchmark}
                        zero={100}
                    />
                    <div className="trend-legend index-legend">
                        <span className="index-legend-key">
                            <i className="index-key" style={{ background: "var(--color-accent)" }} />
                            Portfolio {signedPercent(analysis.change.pct)}
                        </span>
                        {analysis.benchmark && (
                            <span className="index-legend-key">
                                <i className="index-key dashed" />
                                {analysis.benchmark.name} {signedPercent(analysis.benchmark.pct)}
                            </span>
                        )}
                        {chart.series.map((entry) => (
                            <span key={entry.symbol} className="index-legend-key">
                                <i className="index-key" style={{ background: seriesColor(entry.slot) }} />
                                {entry.symbol}
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

type RowProps = {
    mover: Mover;
    order: MoverOrder;
    frame: BarFrame;
    slot: number;
    note: string;
    disabled: boolean;
    onToggle: (symbol: string) => void;
};

function MoverRow({ mover, order, frame, slot, note, disabled, onToggle }: RowProps) {
    const picked = slot >= 0;
    const measure = moverMeasure(mover, order);
    const span = measure === null ? null : barSpan(measure, frame);

    return (
        <label className={`mover-row ${picked ? "picked" : ""}`}>
            <input
                type="checkbox"
                checked={picked}
                disabled={disabled}
                style={picked ? { accentColor: seriesColor(slot) } : undefined}
                onChange={() => onToggle(mover.symbol)}
            />
            <span className="mover-name">
                <strong>{mover.symbol}</strong>
                <span>{note ? `${mover.name} · ${note}` : mover.name}</span>
            </span>
            <span className={`gain-track ${frame.diverging ? "diverging" : ""}`}>
                {span && (
                    <span
                        className={`gain-fill ${(measure ?? 0) >= 0 ? "up" : ""}`}
                        style={{ left: `${span.start}%`, width: `${Math.max(span.length, 0.6)}%` }}
                    />
                )}
            </span>
            <span className={`gain-pct ${(mover.pct ?? -1) >= 0 ? "up" : ""}`}>
                {mover.pct === null ? "–" : signedPercent(mover.pct)}
            </span>
            <span className="gain-amount">{mover.pct === null ? "" : signedWholeMoney(mover.amount)}</span>
        </label>
    );
}

function MoversPanel({ analyzer }: { analyzer: PortfolioAnalyzerState }) {
    const bought = analyzer.basis === "bought";
    const frame = barFrame(analyzer.rows.map((mover) => moverMeasure(mover, analyzer.order)));
    const priced = new Set(analyzer.movers.filter((mover) => mover.pct !== null).map((mover) => mover.symbol));

    return (
        <div className="section panel pf-movers">
            <div className="chart-head">
                <span className="kicker">Movers</span>
                <Switch
                    name="pf-order"
                    options={ORDERS}
                    labels={ORDER_LABELS}
                    value={analyzer.order}
                    onChange={analyzer.setOrder}
                />
            </div>

            <div className="ranges">
                {MOVER_BASES.map((basis) => (
                    <button
                        key={basis}
                        className={`tag range-chip ${analyzer.basis === basis ? "selected" : ""}`}
                        aria-pressed={analyzer.basis === basis}
                        onClick={() => analyzer.setBasis(basis)}
                    >
                        {MOVER_BASIS_LABELS[basis]}
                    </button>
                ))}
            </div>

            {analyzer.analysis ? (
                <div className="mover-rows">
                    {analyzer.rows.map((mover) => {
                        const slot = analyzer.slots.indexOf(mover.symbol);
                        const note = !priced.has(mover.symbol)
                            ? "No market price"
                            : mover.pct === null
                              ? "No cost recorded"
                              : mover.since
                                ? `since ${dayFormat.format(new Date(mover.since))}`
                                : "";

                        return (
                            <MoverRow
                                key={mover.symbol}
                                mover={mover}
                                order={analyzer.order}
                                frame={frame}
                                slot={slot}
                                note={note}
                                disabled={!priced.has(mover.symbol) || (analyzer.full && slot < 0)}
                                onToggle={analyzer.toggle}
                            />
                        );
                    })}
                </div>
            ) : (
                <Waiting analyzer={analyzer} />
            )}

            {bought && <p className="pf-note">Compares what each holding is worth now with what you paid for it.</p>}
        </div>
    );
}

function WhyPanel({ analyzer, onPast }: { analyzer: PortfolioAnalyzerState; onPast: () => void }) {
    const count = analyzer.picked.length;

    return (
        <div className="section panel pf-why">
            <div className="chart-head">
                <span className="kicker">Why it moved</span>
            </div>

            <div className="why-ask">
                <span className="why-hint">
                    {count > 0
                        ? `${analyzer.picked.join(", ")} over ${analyzer.range === "1d" ? "the last session" : "this period"}`
                        : `Tick up to ${MAX_INSIGHT_SYMBOLS} holdings to get the news behind their moves.`}
                </span>
                <button
                    className="btn btn-primary"
                    disabled={count === 0 || analyzer.working}
                    onClick={analyzer.explain}
                >
                    {analyzer.working ? "Reading the news…" : "Explain moves"}
                </button>
            </div>

            {analyzer.explainError && <span className="why-error">{analyzer.explainError}</span>}

            {analyzer.insights.map((insight) => (
                <InsightCard key={insight.id} insight={insight} />
            ))}

            {analyzer.hasPast && (
                <button className="btn btn-ghost why-past" onClick={onPast}>
                    Past analyses
                    <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
                </button>
            )}

            <p className="pf-note">Written by AI from web search results. It can be wrong and is not advice.</p>
        </div>
    );
}

function AllocationPanel({ holdings, analyzer }: { holdings: readonly Holding[]; analyzer: PortfolioAnalyzerState }) {
    const [by, setBy] = useState<AllocationKey>("holding");

    return (
        <div className="section panel pf-allocation">
            <div className="chart-head">
                <span className="kicker">Allocation</span>
                <Switch name="pf-allocation" options={ALLOCATION_KEYS} labels={ALLOCATION_LABELS} value={by} onChange={setBy} />
            </div>
            {by === "holding" && analyzer.analysis ? (
                <>
                    <BubbleCloud analyzer={analyzer} />
                    <Hint id="bubbles">
                        Bigger and more solid means you hold more. Blue rose over the period, red fell, grey barely moved. Pinch or Ctrl + scroll to zoom in, drag to move around.
                    </Hint>
                </>
            ) : (
                <Allocation holdings={holdings} by={by} />
            )}
        </div>
    );
}

export function PortfolioTab() {
    const holdings = useHoldings();
    const analyzer = usePortfolioAnalyzer(useState(INITIAL_ANALYZER));
    const navigate = useNavigate();
    const [past, setPast] = useState(false);

    if (past) return <PastInsights onBack={() => setPast(false)} />;
    if (holdings.isPending) return <div className="tab-content">Loading…</div>;
    if (holdings.isError) return <div className="tab-content">Could not load holdings</div>;

    const total = holdings.data.reduce((sum, holding) => addCents(sum, holdingValue(holding)), cents(0));
    const analysis = analyzer.analysis;

    return (
        <div className="tab-content">
            <div className={`home pf ${analyzer.updating ? "updating" : ""}`}>
                <button className="btn btn-ghost pf-back" onClick={() => navigate("accounts")}>
                    <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
                    Accounts
                </button>
                <div className="pf-head">
                    <div className="summary">
                        <span className="kicker">Portfolio</span>
                        <div className="net-worth">
                            <span className="net-worth-currency">{currencySymbol()}</span>
                            <span>{formatAmount(total)}</span>
                        </div>
                        {analysis && (
                            <div className={`delta ${analysis.change.favourable ? "up" : ""}`}>
                                <span className="delta-amount">{signedAmount(analysis.change.amount)}</span>
                                <span className="delta-pct">{signedPercent(analysis.change.pct)}</span>
                                <span className="delta-vs">
                                    from price moves · {periodLabel(analysis.from, analysis.to, analyzer.range === "1d")}
                                </span>
                            </div>
                        )}
                    </div>
                    <RangePicker
                        ranges={analyzer.ranges}
                        active={analyzer.range}
                        onSelect={analyzer.selectRange}
                        custom={analyzer.custom}
                        onCustom={analyzer.setCustom}
                        bounds={analyzer.bounds}
                    />
                </div>

                <div className="pf-body">
                    <div className="pf-col pf-side">
                        <MoversPanel analyzer={analyzer} />
                        <AllocationPanel holdings={holdings.data} analyzer={analyzer} />
                    </div>
                    <div className="pf-col pf-main">
                        <ChartPanel analyzer={analyzer} />
                        <WhyPanel analyzer={analyzer} onPast={() => setPast(true)} />
                    </div>
                </div>
            </div>
        </div>
    );
}
