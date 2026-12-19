export const LIST_PAGE = 10;

export function moreLabel(shown: number, total: number): string | null {
    const next = Math.min(LIST_PAGE, total - shown);
    return next > 0 ? `Show ${next} more` : null;
}
