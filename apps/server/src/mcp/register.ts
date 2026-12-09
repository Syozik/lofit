import type { Context } from "hono";
import { env } from "../env";
import { spend } from "../quota";

export async function registerClient(c: Context, register: (request: Request) => Promise<Response>) {
    const caller = c.req.header(env.clientIpHeader)?.trim() || "local";
    spend(`register:${caller}`, 30, 60 * 60_000, "Too many apps registered from here. Try again later.");

    const body: unknown = await c.req.raw.clone().json().catch(() => null);
    if (!body || typeof body !== "object" || "application_type" in body) return register(c.req.raw);

    const uris = "redirect_uris" in body && Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    const desktop = uris.some((uri) => typeof uri === "string" && !uri.startsWith("https:"));
    if (!desktop) return register(c.req.raw);

    const headers = new Headers(c.req.raw.headers);
    headers.delete("content-length");
    return register(
        new Request(c.req.raw.url, {
            method: "POST",
            headers,
            body: JSON.stringify({ ...body, application_type: "native" }),
        }),
    );
}
