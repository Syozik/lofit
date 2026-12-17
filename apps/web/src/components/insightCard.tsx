import { INSIGHT_CONFIDENCE_LABELS } from "@lofit/domain";
import type { Insight } from "@lofit/domain";
import { insightMove, insightPeriod, sourceHost } from "@lofit/view";

export function InsightCard({ insight }: { insight: Insight }) {
    return (
        <article className="insight">
            <header className="insight-head">
                <span className="insight-symbol">{insight.symbol}</span>
                <span className="insight-name">{insight.name}</span>
                <span className={`insight-move ${insight.movePct >= 0 ? "up" : ""}`}>{insightMove(insight)}</span>
            </header>
            <span className="insight-period">{insightPeriod(insight)}</span>

            {insight.status === "pending" && (
                <p className="insight-wait" role="status">
                    Searching the news. This takes up to a minute.
                </p>
            )}

            {insight.status === "failed" && (
                <p className="insight-wait">Could not explain this move. Ask again to retry.</p>
            )}

            {insight.status === "done" && (
                <>
                    <p className="insight-summary">{insight.summary}</p>

                    {insight.drivers.length > 0 && (
                        <ul className="insight-drivers">
                            {insight.drivers.map((driver) => (
                                <li key={driver.title} className="insight-driver">
                                    <strong>{driver.title}</strong>
                                    <p>{driver.detail}</p>
                                    {driver.sources.map((source) => (
                                        <a
                                            key={source.url}
                                            className="insight-source"
                                            href={source.url}
                                            target="_blank"
                                            rel="noreferrer noopener"
                                        >
                                            <span>{source.title || sourceHost(source.url)}</span>
                                            <span className="insight-host">{sourceHost(source.url)}</span>
                                        </a>
                                    ))}
                                </li>
                            ))}
                        </ul>
                    )}

                    {insight.outlook && (
                        <div className="insight-outlook">
                            <span className="kicker">What could matter next</span>
                            <p>{insight.outlook}</p>
                        </div>
                    )}

                    {insight.confidence && (
                        <span className={`insight-confidence ${insight.confidence}`}>
                            {INSIGHT_CONFIDENCE_LABELS[insight.confidence]}
                        </span>
                    )}
                </>
            )}
        </article>
    );
}
