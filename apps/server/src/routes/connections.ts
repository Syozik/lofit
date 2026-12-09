import { zValidator } from "@hono/zod-validator";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { MCP_RESOURCE } from "../auth/auth";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } from "../db/schema";

export const connectionsRoute = new Hono<AuthEnv>()
    .get("/", async (c) => {
        const rows = await db
            .select({ id: oauthConsents.id, name: oauthClients.name, connectedAt: oauthConsents.createdAt })
            .from(oauthConsents)
            .innerJoin(oauthClients, eq(oauthClients.clientId, oauthConsents.clientId))
            .where(eq(oauthConsents.userId, c.var.userId))
            .orderBy(desc(oauthConsents.createdAt));

        return c.json({
            url: MCP_RESOURCE,
            connections: rows.map((row) => ({
                id: row.id,
                name: row.name?.trim() || "Unnamed app",
                connectedAt: row.connectedAt.toISOString(),
            })),
        });
    })
    .delete(
        "/:id",
        zValidator("param", z.object({ id: z.uuid() }), (result) => {
            if (!result.success) throw new HTTPException(404, { message: "No such connection" });
        }),
        async (c) => {
            const userId = c.var.userId;

            await db.transaction(async (tx) => {
                const [gone] = await tx
                    .delete(oauthConsents)
                    .where(and(eq(oauthConsents.id, c.req.valid("param").id), eq(oauthConsents.userId, userId)))
                    .returning({ clientId: oauthConsents.clientId });
                if (!gone) throw new HTTPException(404, { message: "No such connection" });

                await tx
                    .delete(oauthAccessTokens)
                    .where(and(eq(oauthAccessTokens.userId, userId), eq(oauthAccessTokens.clientId, gone.clientId)));
                await tx
                    .delete(oauthRefreshTokens)
                    .where(and(eq(oauthRefreshTokens.userId, userId), eq(oauthRefreshTokens.clientId, gone.clientId)));
            });

            return c.body(null, 204);
        },
    );
