import { answerConnection, fetchConnectingApp } from "@lofit/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

function hostOf(url: string | null): string | null {
    try {
        return url ? new URL(url).host : null;
    } catch {
        return null;
    }
}

export function ConnectApp() {
    const query = window.location.search.slice(1);
    const params = new URLSearchParams(query);
    const clientId = params.get("client_id");
    const returnsTo = hostOf(params.get("redirect_uri"));
    const scopes = (params.get("scope") ?? "").split(" ");
    const reads = scopes.includes("lofit:read");
    const writes = scopes.includes("lofit:trips");
    const app = useQuery({
        queryKey: ["connecting-app", clientId],
        queryFn: () => fetchConnectingApp(clientId ?? ""),
        enabled: clientId !== null,
        retry: false,
    });
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function answer(accept: boolean) {
        setPending(true);
        setError(null);
        try {
            window.location.assign(await answerConnection(accept, query));
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : "Something went wrong.");
            setPending(false);
        }
    }

    const broken = clientId === null || app.isError;

    return (
        <main className="gate">
            <div className="gate-card">
                <div className="gate-head">
                    <span className="wordmark">lofit</span>
                    <span className="gate-note">
                        {broken
                            ? "This link is not a valid connection request. Start again from your AI app."
                            : app.data
                              ? writes
                                  ? `${app.data} wants to add shared expenses to your lofit${reads ? " and read your data" : ""}.`
                                  : `${app.data} wants to read your lofit data.`
                              : "One moment…"}
                    </span>
                </div>

                {!broken && app.data && (
                    <>
                        <ul className="connect-list">
                            {writes && (
                                <>
                                    <li>Create shared expenses and keep them up to date</li>
                                    <li>Record your share as spending from an account you pick</li>
                                    <li>Add tags, and see the names of your accounts</li>
                                </>
                            )}
                            {(reads || !writes) && (
                                <>
                                    <li>Account balances and net worth</li>
                                    <li>Transactions, tags and budgets</li>
                                    <li>Holdings, trades and recurring entries</li>
                                </>
                            )}
                        </ul>
                        <span className="gate-hint">
                            {writes
                                ? reads
                                    ? "It can change shared expenses it created, and nothing else. What it reads is sent to the company behind that app."
                                    : "It can't see your balances, transactions or holdings, and it can only change shared expenses it created."
                                : "It can't add, change or delete anything. What it reads is sent to the company behind that app."}{" "}
                            You can remove access in Settings at any time.
                        </span>
                        {returnsTo && <span className="gate-hint">You'll be sent back to {returnsTo}.</span>}
                        {error && <span className="gate-error">{error}</span>}
                        <div className="settings-delete-actions">
                            <button className="btn btn-secondary" disabled={pending} onClick={() => void answer(false)}>
                                Cancel
                            </button>
                            <button className="btn btn-primary" disabled={pending} onClick={() => void answer(true)}>
                                {pending ? "One moment…" : "Allow"}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </main>
    );
}
