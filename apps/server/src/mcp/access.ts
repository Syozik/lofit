import { createResourceServerChallenge, oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { EURO, isCurrency } from "@lofit/domain";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { auth, MCP_RESOURCE, READ_SCOPE, TRIPS_SCOPE } from "../auth/auth";
import type { AuthEnv } from "../auth/session";
import { db } from "../db/client";
import { oauthConsents, users } from "../db/schema";

const resource = oauthProviderResourceClient(auth).getActions();
const origin = new URL(MCP_RESOURCE).origin;
const ISSUER = `${origin}/api/auth`;
const RESOURCE_METADATA = `${origin}/.well-known/oauth-protected-resource/mcp`;

function refused(error: unknown, scope: string): Response {
    const challenge = createResourceServerChallenge(error, MCP_RESOURCE, { challengeScopes: [scope] });
    if (!challenge) return Response.json({ error: "This connection does not have that permission" }, { status: 403 });
    return Response.json(
        { error: challenge.message },
        { status: challenge.statusCode, headers: new Headers(challenge.headers as Record<string, string>) },
    );
}

export const requireScope = (scope: string) =>
    createMiddleware<AuthEnv>(async (c, next) => {
        let token;
        try {
            token = await resource.verifyAccessTokenRequest(c.req.raw, {
                verifyOptions: { audience: MCP_RESOURCE, issuer: ISSUER },
                requiredScopes: [scope],
            });
        } catch (error) {
            return refused(error, scope);
        }

        const [granted] =
            typeof token.sub === "string" && typeof token.azp === "string"
                ? await db
                      .select({ userId: users.id, currency: users.currency })
                      .from(oauthConsents)
                      .innerJoin(users, eq(users.id, oauthConsents.userId))
                      .where(and(eq(oauthConsents.userId, token.sub), eq(oauthConsents.clientId, token.azp)))
                      .limit(1)
                : [];

        if (!granted) {
            return c.json({ error: "This connection was removed" }, 401, {
                "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${RESOURCE_METADATA}"`,
            });
        }

        c.set("userId", granted.userId);
        c.set("currency", isCurrency(granted.currency) ? granted.currency : EURO);
        await next();
    });

export const requireAccessToken = requireScope(READ_SCOPE);

const PROTECTED = {
    resource: MCP_RESOURCE,
    authorization_servers: [ISSUER],
    scopes_supported: [READ_SCOPE, TRIPS_SCOPE],
};

const serverMetadata = oauthProviderAuthServerMetadata(auth as never);

export const wellKnownRoute = new Hono()
    .get("/oauth-protected-resource/*", async (c) =>
        c.json(await resource.getProtectedResourceMetadata(PROTECTED)),
    )
    .get("/oauth-protected-resource", async (c) =>
        c.json(await resource.getProtectedResourceMetadata(PROTECTED)),
    )
    .get("/oauth-authorization-server/*", (c) => serverMetadata(c.req.raw))
    .get("/oauth-authorization-server", (c) => serverMetadata(c.req.raw));
