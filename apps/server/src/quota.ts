import { HTTPException } from "hono/http-exception";

const used = new Map<string, { count: number; resetAt: number }>();

export function spend(key: string, limit: number, windowMs: number, message: string, units = 1): void {
    const now = Date.now();
    const entry = used.get(key);
    const fresh = !entry || entry.resetAt <= now;
    if ((fresh ? 0 : entry.count) + units > limit) throw new HTTPException(429, { message });

    if (fresh) used.set(key, { count: units, resetAt: now + windowMs });
    else entry.count += units;

    if (used.size > 10_000) {
        for (const [stale, value] of used) if (value.resetAt <= now) used.delete(stale);
    }
}
