export type Bubble = {
    key: string;
    x: number;
    y: number;
    r: number;
};

type Sized = { key: string; value: number };

const MIN_RATIO = 0.16;

function overlaps(circle: Bubble, placed: readonly Bubble[]): boolean {
    return placed.some((other) => Math.hypot(other.x - circle.x, other.y - circle.y) < other.r + circle.r - 1e-6);
}

function touching(one: Bubble, other: Bubble, r: number): { x: number; y: number }[] {
    const reachOne = one.r + r;
    const reachOther = other.r + r;
    const apart = Math.hypot(other.x - one.x, other.y - one.y);
    if (apart === 0 || apart > reachOne + reachOther) return [];

    const along = (reachOne ** 2 - reachOther ** 2 + apart ** 2) / (2 * apart);
    const off = Math.sqrt(Math.max(0, reachOne ** 2 - along ** 2));
    const ux = (other.x - one.x) / apart;
    const uy = (other.y - one.y) / apart;
    const baseX = one.x + ux * along;
    const baseY = one.y + uy * along;

    return [
        { x: baseX - uy * off, y: baseY + ux * off },
        { x: baseX + uy * off, y: baseY - ux * off },
    ];
}

export function packBubbles(items: readonly Sized[], width: number, height: number, gap = 3): Bubble[] {
    const sized = items.filter((item) => item.value > 0).sort((one, other) => other.value - one.value);
    const largest = sized[0]?.value ?? 0;
    if (largest <= 0 || width <= 0 || height <= 0) return [];

    const stretch = width / height;
    const placed: Bubble[] = [];

    for (const item of sized) {
        const r = Math.max(MIN_RATIO, Math.sqrt(item.value / largest));
        const first = placed[0];
        if (!first) {
            placed.push({ key: item.key, x: 0, y: 0, r });
            continue;
        }

        let best: Bubble = { key: item.key, x: first.x + first.r + r, y: first.y, r };
        let nearest = Infinity;
        for (let one = 0; one < placed.length; one += 1) {
            for (let other = one + 1; other < placed.length; other += 1) {
                for (const spot of touching(placed[one] as Bubble, placed[other] as Bubble, r)) {
                    const candidate = { key: item.key, ...spot, r };
                    const distance = Math.hypot(spot.x / stretch, spot.y);
                    if (distance < nearest && !overlaps(candidate, placed)) {
                        best = candidate;
                        nearest = distance;
                    }
                }
            }
        }
        placed.push(best);
    }

    const left = Math.min(...placed.map((bubble) => bubble.x - bubble.r));
    const right = Math.max(...placed.map((bubble) => bubble.x + bubble.r));
    const top = Math.min(...placed.map((bubble) => bubble.y - bubble.r));
    const bottom = Math.max(...placed.map((bubble) => bubble.y + bubble.r));
    const scale = Math.min(width / (right - left), height / (bottom - top));
    const shiftX = (width - (right - left) * scale) / 2 - left * scale;
    const shiftY = (height - (bottom - top) * scale) / 2 - top * scale;

    return placed.map((bubble) => ({
        key: bubble.key,
        x: bubble.x * scale + shiftX,
        y: bubble.y * scale + shiftY,
        r: Math.max(2, bubble.r * scale - gap / 2),
    }));
}

const FAINT = 0.07;
const FADE_CURVE = 1.6;
const SOLID = 0.9;
const INVERTED_FROM = 0.75;

export function bubbleOpacity(bubble: Pick<Bubble, "r">, bubbles: readonly Pick<Bubble, "r">[]): number {
    const largest = Math.max(...bubbles.map((other) => other.r));
    return FAINT + (SOLID - FAINT) * (largest > 0 ? bubble.r / largest : 1) ** FADE_CURVE;
}

export function bubbleInverted(opacity: number): boolean {
    return opacity >= INVERTED_FROM;
}

const LABEL_FAINT = 0.5;

export function bubbleLabelOpacity(opacity: number): number {
    const share = Math.min(Math.max((opacity - FAINT) / (SOLID - FAINT), 0), 1);
    return LABEL_FAINT + (1 - LABEL_FAINT) * share;
}

const FULL_MOVE = 2;
const STRONG_FROM = 0.6;

export function bubbleStrength(pct: number | null, all: readonly (number | null)[]): number {
    if (pct === null) return 0;
    const reach = Math.max(FULL_MOVE, ...all.map((other) => Math.abs(other ?? 0)));
    return Math.min(1, Math.abs(pct) / reach);
}

export function bubbleStrong(strength: number): boolean {
    return strength >= STRONG_FROM;
}

function channels(hex: string): [number, number, number] {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function mixHex(from: string, to: string, share: number): string {
    const start = channels(from);
    const end = channels(to);
    const mixed = start.map((channel, at) => Math.round(channel + ((end[at] ?? channel) - channel) * share));
    return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export type Zoom = { scale: number; x: number; y: number };

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };

const MAX_ZOOM = 6;

function within(zoom: Zoom, width: number, height: number): Zoom {
    const scale = Math.min(Math.max(zoom.scale, 1), MAX_ZOOM);
    return {
        scale,
        x: Math.min(0, Math.max(width * (1 - scale), zoom.x)),
        y: Math.min(0, Math.max(height * (1 - scale), zoom.y)),
    };
}

export function zoomBy(zoom: Zoom, factor: number, atX: number, atY: number, width: number, height: number): Zoom {
    const scale = Math.min(Math.max(zoom.scale * factor, 1), MAX_ZOOM);
    const grow = scale / zoom.scale;
    return within({ scale, x: atX - (atX - zoom.x) * grow, y: atY - (atY - zoom.y) * grow }, width, height);
}

export function panBy(zoom: Zoom, dx: number, dy: number, width: number, height: number): Zoom {
    return within({ scale: zoom.scale, x: zoom.x + dx, y: zoom.y + dy }, width, height);
}
