import { LIST_PAGE, moreLabel } from "@lofit/view";
import { Button } from "./Button";

type Props = { shown: number; total: number; onMore: (shown: number) => void };

export function ShowMore({ shown, total, onMore }: Props) {
    const label = moreLabel(shown, total);
    if (!label) return null;

    return <Button variant="ghost" label={label} onPress={() => onMore(shown + LIST_PAGE)} />;
}
