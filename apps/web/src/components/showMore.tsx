import { LIST_PAGE, moreLabel } from "@lofit/view";

type Props = { shown: number; total: number; onMore: (shown: number) => void };

export function ShowMore({ shown, total, onMore }: Props) {
    const label = moreLabel(shown, total);
    if (!label) return null;

    return (
        <button className="btn btn-ghost show-more" onClick={() => onMore(shown + LIST_PAGE)}>
            {label}
        </button>
    );
}
