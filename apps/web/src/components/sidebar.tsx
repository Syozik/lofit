import type { LucideIcon } from "lucide-react";
import { Eye, EyeOff, LogOut, Plus, Settings } from "lucide-react";
import type { TabName } from "../navigation";
import { toggleAmountsHidden, useAmountsHidden } from "../privacy";
import { Indicator } from "./indicator";

type Item = {
    label: string;
    Icon: LucideIcon;
};

type Props<Name extends TabName> = {
    items: Record<Name, Item>;
    current: Name;
    onSelect: (tab: Name) => void;
    onAdd: () => void;
    onSettings: () => void;
    onSignOut: () => void;
};

export function Sidebar<Name extends TabName>({ items, current, onSelect, onAdd, onSettings, onSignOut }: Props<Name>) {
    const hidden = useAmountsHidden();
    const HideIcon = hidden ? EyeOff : Eye;

    return (
        <aside className="sidebar">
            <div className="sidebar-brand">
                <span className="wordmark">lofit</span>
                <Indicator />
            </div>

            <button className="sidebar-add" aria-keyshortcuts="N" onClick={onAdd}>
                <Plus size={16} strokeWidth={2} aria-hidden />
                Log entry
                <kbd className="sidebar-kbd" aria-hidden>
                    N
                </kbd>
            </button>

            <nav className="sidebar-nav">
                {(Object.entries(items) as [Name, Item][]).map(([name, { label, Icon }]) => (
                    <button
                        key={name}
                        className={`sidebar-link ${current === name ? "active" : ""}`}
                        aria-current={current === name ? "page" : undefined}
                        onClick={() => onSelect(name)}
                    >
                        <Icon size={17} strokeWidth={current === name ? 2 : 1.5} aria-hidden />
                        {label}
                    </button>
                ))}
            </nav>

            <div className="sidebar-foot">
                <button className="sidebar-link sidebar-out" aria-pressed={hidden} onClick={toggleAmountsHidden}>
                    <HideIcon size={16} strokeWidth={1.5} aria-hidden />
                    {hidden ? "Show amounts" : "Hide amounts"}
                </button>

                <button className="sidebar-link sidebar-out" onClick={onSettings}>
                    <Settings size={16} strokeWidth={1.5} aria-hidden />
                    Settings
                </button>

                <button className="sidebar-link sidebar-out" onClick={onSignOut}>
                    <LogOut size={16} strokeWidth={1.5} aria-hidden />
                    Sign out
                </button>
            </div>
        </aside>
    );
}
