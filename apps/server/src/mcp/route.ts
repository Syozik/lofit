import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/session";
import { spend } from "../quota";
import { requireAccessToken } from "./access";
import { buildServer } from "./tools";

export const mcpRoute = new Hono<AuthEnv>()
    .use(requireAccessToken)
    .post("/", async (c) => {
        spend(`mcp:${c.var.userId}`, 120, 60_000, "Too many requests from your AI app. Try again in a minute.");

        const server = buildServer({ userId: c.var.userId, currency: c.var.currency });
        const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
        await server.connect(transport);
        return transport.handleRequest(c.req.raw);
    })
    .all("/", (c) => c.json({ error: "Method not allowed" }, 405, { Allow: "POST" }));
