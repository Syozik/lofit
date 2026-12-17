import { signOut, useDisplayCurrency, useHoldings, useSession } from "@lofit/api";
import { isCurrency } from "@lofit/domain";
import type { Currency } from "@lofit/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { ChartLine, ChartPie, Eye, EyeOff, LogOut, Plus, Receipt, Settings, WalletCards } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import "./App.css";
import { EntrySheet } from "./components/entrySheet";
import { ConnectApp } from "./components/connectApp";
import { SignIn } from "./components/signIn";
import { NetWorthTab } from "./components/netWorthTab";
import { AccountsTab } from "./components/accountsTab";
import { SpendingTab } from "./components/spendingTab";
import { PortfolioTab } from "./components/portfolioTab";
import { TabButton } from "./components/tabButton";
import { Indicator } from "./components/indicator";
import { SettingsSheet } from "./components/settingsSheet";
import { Sidebar } from "./components/sidebar";
import { NavigationContext } from "./navigation";
import type { TabName } from "./navigation";
import { ToastContext } from "./toast";
import type { ToastAction } from "./toast";
import { toggleAmountsHidden, useAmountsHidden } from "./privacy";
import { isSheetOpen } from "./sheets";
import { useDesktop } from "./useDesktop";

type Tab = {
    label: string;
    Icon: LucideIcon;
    Component: React.FC;
};

const LEDGER_TABS = {
    netWorth: { label: "Net worth", Icon: ChartPie, Component: NetWorthTab },
    accounts: { label: "Accounts", Icon: WalletCards, Component: AccountsTab },
    spending: { label: "Spending", Icon: Receipt, Component: SpendingTab },
} satisfies Partial<Record<TabName, Tab>>;

const TABS: Record<TabName, Tab> = {
    ...LEDGER_TABS,
    portfolio: { label: "Portfolio", Icon: ChartLine, Component: PortfolioTab },
};

const TOAST_MS = 1000;

function AppShell({ signedUpWith }: { signedUpWith: Currency }) {
    const queryClient = useQueryClient();
    const currency = useDisplayCurrency(signedUpWith);
    const [chosenTab, setCurrentTab] = useState<TabName>("netWorth");
    const invested = (useHoldings().data?.length ?? 0) > 0;
    const tabs: Partial<Record<TabName, Tab>> = invested ? TABS : LEDGER_TABS;
    const currentTab = tabs[chosenTab] ? chosenTab : "netWorth";
    const [sheetOpen, setSheetOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [toast, setToast] = useState<{ message: string; action?: ToastAction } | null>(null);
    const ActiveTab = TABS[currentTab].Component;
    const desktop = useDesktop();
    const hidden = useAmountsHidden();
    const HideIcon = hidden ? EyeOff : Eye;

    useEffect(() => {
        if (!desktop) return;
        function onKey(event: KeyboardEvent) {
            if (event.key !== "n" || event.metaKey || event.ctrlKey || event.altKey) return;
            if (isSheetOpen()) return;
            if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable]"))
                return;
            event.preventDefault();
            setSheetOpen(true);
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [desktop]);

    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), TOAST_MS);
        return () => clearTimeout(timer);
    }, [toast]);

    const show = useCallback(
        (message: string, action?: ToastAction) =>
            setToast(action ? { message, action } : { message }),
        [],
    );

    async function leave() {
        await signOut();
        queryClient.clear();
    }

    return (
        <NavigationContext.Provider value={setCurrentTab}>
            <ToastContext.Provider value={show}>
                <main className="main-container">
                    {desktop ? (
                        <Sidebar
                            items={tabs}
                            current={currentTab}
                            onSelect={setCurrentTab}
                            onAdd={() => setSheetOpen(true)}
                            onSettings={() => setSettingsOpen(true)}
                            onSignOut={() => void leave()}
                        />
                    ) : (
                        <div className="app-header">
                            <span className="wordmark">lofit</span>
                            <Indicator />
                            <button
                                className="btn btn-ghost btn-icon"
                                style={{ marginLeft: "auto" }}
                                aria-label={hidden ? "Show amounts" : "Hide amounts"}
                                aria-pressed={hidden}
                                onClick={toggleAmountsHidden}
                            >
                                <HideIcon size={16} strokeWidth={1.5} aria-hidden />
                            </button>
                            <button
                                className="btn btn-ghost btn-icon"
                                aria-label="Settings"
                                onClick={() => setSettingsOpen(true)}
                            >
                                <Settings size={16} strokeWidth={1.5} aria-hidden />
                            </button>
                            <button
                                className="btn btn-ghost btn-icon"
                                aria-label="Sign out"
                                onClick={() => void leave()}
                            >
                                <LogOut size={16} strokeWidth={1.5} aria-hidden />
                            </button>
                        </div>
                    )}
                    <ActiveTab key={currency} />
                    {!desktop && (
                        <div className="tabs">
                            {Object.entries(tabs).map(([name, tab]) => (
                                <TabButton
                                    key={name}
                                    title={tab.label}
                                    icon={tab.Icon}
                                    onClick={() => setCurrentTab(name as TabName)}
                                    isActive={currentTab === name}
                                />
                            ))}
                            <button
                                className="tab-add"
                                aria-label="Log an entry"
                                onClick={() => setSheetOpen(true)}
                            >
                                <Plus size={22} strokeWidth={1.5} aria-hidden />
                            </button>
                        </div>
                    )}

                    {toast && (
                        <div className="toast">
                            <span>{toast.message}</span>
                            {toast.action && (
                                <button
                                    className="btn btn-ghost toast-action"
                                    onClick={() => {
                                        toast.action?.run();
                                        setToast(null);
                                    }}
                                >
                                    {toast.action.label}
                                </button>
                            )}
                        </div>
                    )}

                    {sheetOpen && <EntrySheet onClose={() => setSheetOpen(false)} onSaved={show} />}
                    {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} onSaved={show} />}
                </main>
            </ToastContext.Provider>
        </NavigationContext.Provider>
    );
}

function App() {
    const { data: session, isPending } = useSession();

    if (isPending) return <main className="gate" />;
    if (!session) return <SignIn />;
    if (window.location.pathname === "/consent") return <ConnectApp />;

    const currency = session.user.currency;
    return <AppShell signedUpWith={isCurrency(currency) ? currency : "EUR"} />;
}

export default App;
