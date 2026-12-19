import { insightRun, useInsights } from "@lofit/api";
import { pastInsights } from "@lofit/domain";
import { insightDay, LIST_PAGE } from "@lofit/view";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { InsightCard } from "./insightCard";
import { ShowMore } from "./showMore";

export function PastInsights({ onBack }: { onBack: () => void }) {
    const insights = useInsights();
    const past = pastInsights(insights.data ?? [], insightRun());
    const [picked, setPicked] = useState<string | null>(null);
    const [listed, setListed] = useState(LIST_PAGE);
    const shown = past.find((insight) => insight.id === picked) ?? past[0];

    return (
        <div className="tab-content">
            <div className="home pf">
                <button className="btn btn-ghost pf-back" onClick={onBack}>
                    <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
                    Portfolio
                </button>
                <div className="section panel">
                    <div className="chart-head">
                        <span className="kicker">Past analyses</span>
                    </div>
                    {shown ? (
                        <div className="past">
                            <nav className="past-list" aria-label="Past analyses">
                                {past.slice(0, listed).map((insight) => (
                                    <button
                                        key={insight.id}
                                        className={`past-item ${insight.id === shown.id ? "on" : ""}`}
                                        aria-current={insight.id === shown.id}
                                        onClick={() => setPicked(insight.id)}
                                    >
                                        <span className="past-symbol">{insight.symbol}</span>
                                        <span className="past-day">{insightDay(insight)}</span>
                                    </button>
                                ))}
                                <ShowMore shown={listed} total={past.length} onMore={setListed} />
                            </nav>
                            <div key={shown.id} className="past-detail">
                                <InsightCard insight={shown} />
                            </div>
                        </div>
                    ) : (
                        <p className="pf-note">{insights.isPending ? "Loading…" : "No past analyses yet."}</p>
                    )}
                    <p className="pf-note">Written by AI from web search results. It can be wrong and is not advice.</p>
                </div>
            </div>
        </div>
    );
}
