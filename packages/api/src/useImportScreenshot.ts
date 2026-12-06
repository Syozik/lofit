import type { HoldingImport, ScreenshotImport } from "@lofit/domain";
import { useMutation } from "@tanstack/react-query";
import { importHoldings, importScreenshot } from "./imports";
import type { Screenshot } from "./imports";

export function useImportScreenshot() {
    return useMutation<ScreenshotImport, Error, Screenshot>({ mutationFn: importScreenshot });
}

export function useImportHoldings() {
    return useMutation<HoldingImport, Error, Screenshot>({ mutationFn: importHoldings });
}
