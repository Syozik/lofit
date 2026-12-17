import { useHoldings } from "@lofit/api";
import { useGuest } from "../mode";

export function usePortfolioTab(): boolean {
    const guest = useGuest();
    const holdings = useHoldings();
    return !guest && (holdings.data?.length ?? 0) > 0;
}
