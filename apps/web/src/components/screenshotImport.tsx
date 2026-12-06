import { ApiError } from "@lofit/api";
import type { Screenshot } from "@lofit/api";
import { useEffect, useLayoutEffect, useState } from "react";

type MediaType = Screenshot["mediaType"];

const MEDIA_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const MAX_BASE64 = 4_500_000;

const PDF = "application/pdf";

const TOO_LARGE = "This file is too large";

function isStatement(file: File): boolean {
    return file.type === PDF;
}

function readBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
        reader.onerror = () => reject(new Error("Couldn't read that file"));
        reader.readAsDataURL(blob);
    });
}

async function asJpeg(file: File, scale: number): Promise<string> {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.85).split(",", 2)[1] ?? "";
}

async function encode(file: File): Promise<Screenshot> {
    const image = await readBase64(file);
    if (isStatement(file)) {
        if (image.length > MAX_BASE64) throw new Error(TOO_LARGE);
        return { image, mediaType: PDF };
    }
    if (MEDIA_TYPES.includes(file.type) && image.length <= MAX_BASE64) {
        return { image, mediaType: file.type as MediaType };
    }

    let scale = Math.min(1, Math.sqrt(MAX_BASE64 / image.length));
    let jpeg = await asJpeg(file, scale);
    while (jpeg.length > MAX_BASE64 && scale > 0.1) {
        scale *= 0.75;
        jpeg = await asJpeg(file, scale);
    }
    return { image: jpeg, mediaType: "image/jpeg" };
}

function messageOf(error: unknown): string {
    if (error instanceof ApiError) return error.message.replace(/^API \d+: /, "");
    if (error instanceof TypeError) return "Couldn't reach lofit. Importing needs a connection.";
    return error instanceof Error ? error.message : "Something went wrong";
}

type Found = { drafts: readonly unknown[]; skipped: number };

type Stage<T extends Found> =
    | { step: "reading" }
    | { step: "failed"; message: string }
    | { step: "found"; found: T };

type Props<T extends Found> = {
    file: File;
    read: (screenshot: Screenshot) => Promise<T>;
    what?: string;
    onBack: () => void;
    onClose: () => void;
    onFound: (found: T) => void;
};

export function ScreenshotImport<T extends Found>({ file, read, what = "entries", onBack, onClose, onFound }: Props<T>) {
    const [stage, setStage] = useState<Stage<T>>({ step: "reading" });

    const statement = isStatement(file);
    const source = statement ? "statement" : "screenshot";

    useEffect(() => {
        if (stage.step !== "reading") return;
        let live = true;
        encode(file)
            .then(read)
            .then(
                (found) => {
                    if (live) setStage({ step: "found", found });
                },
                (error: unknown) => {
                    if (live) setStage({ step: "failed", message: messageOf(error) });
                },
            );
        return () => {
            live = false;
        };
    }, [file, stage.step, read]);

    useLayoutEffect(() => {
        if (stage.step === "found" && stage.found.drafts.length > 0) onFound(stage.found);
    }, [stage, onFound]);

    if (stage.step === "reading") {
        return (
            <>
                <div className="sheet-head">
                    <h4 className="sheet-title">From {source}</h4>
                </div>
                <div className="import-status" role="status">
                    <span className="import-spinner" aria-hidden />
                    <span className="import-status-title">Reading {source}…</span>
                    <span className="import-status-note">
                        {statement ? "Statements can take up to a minute" : "This takes a few seconds"}
                    </span>
                </div>
                <div className="sheet-actions">
                    <button className="btn btn-secondary" onClick={onBack}>
                        Cancel
                    </button>
                </div>
            </>
        );
    }

    if (stage.step === "failed") {
        return (
            <>
                <div className="sheet-head">
                    <h4 className="sheet-title">From {source}</h4>
                </div>
                <div className="import-status" role="alert">
                    <span className="import-status-title">Couldn't read the {source}</span>
                    <span className="import-status-note">{stage.message}</span>
                </div>
                <div className="sheet-actions">
                    <button className="btn btn-secondary" onClick={onBack}>
                        Back
                    </button>
                    {stage.message !== TOO_LARGE && (
                        <button className="btn btn-primary sheet-save" onClick={() => setStage({ step: "reading" })}>
                            Try again
                        </button>
                    )}
                </div>
            </>
        );
    }

    const { skipped } = stage.found;
    const skippedNote = skipped > 0 ? `Skipped ${skipped} already logged` : undefined;

    if (stage.found.drafts.length > 0) return null;

    return (
        <>
            <div className="sheet-head">
                <h4 className="sheet-title">Nothing new found</h4>
            </div>
            <div className="import-status">
                <span className="import-status-note">
                    {skippedNote ?? `No ${what} could be read from this ${source}.`}
                </span>
            </div>
            <div className="sheet-actions">
                <button className="btn btn-secondary" onClick={onBack}>
                    Back
                </button>
                <button className="btn btn-primary sheet-save" onClick={onClose}>
                    Close
                </button>
            </div>
        </>
    );
}
