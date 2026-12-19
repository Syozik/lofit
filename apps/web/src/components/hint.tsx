import { Info, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

function seen(key: string): boolean {
    try {
        return localStorage.getItem(key) === "1";
    } catch {
        return false;
    }
}

export function Hint({ id, children }: { id: string; children: ReactNode }) {
    const key = `lofit-hint-${id}`;
    const [hidden, setHidden] = useState(() => seen(key));
    if (hidden) return null;

    const dismiss = () => {
        setHidden(true);
        try {
            localStorage.setItem(key, "1");
        } catch (error) {
            console.warn("Could not remember the dismissed hint", error);
        }
    };

    return (
        <div className="hint" role="note">
            <Info className="hint-icon" size={15} strokeWidth={1.5} aria-hidden />
            <p>{children}</p>
            <button className="hint-close" aria-label="Hide this tip" onClick={dismiss}>
                <X size={15} strokeWidth={1.5} aria-hidden />
            </button>
        </div>
    );
}
