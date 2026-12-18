import { CURRENCIES, DEFAULT_GROUP_NAMES, DEFAULT_TAGS, EURO, INVESTMENTS_GROUP } from "@lofit/domain";
import { expo } from "@better-auth/expo";
import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import type { BetterAuthPlugin } from "better-auth";
import { z } from "zod";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins/bearer";
import { jwt } from "better-auth/plugins";
import { db } from "../db/client";
import {
    authAccounts,
    authJwks,
    authSessions,
    authVerifications,
    groups,
    oauthAccessTokens,
    oauthClientAssertions,
    oauthClientResources,
    oauthClients,
    oauthConsents,
    oauthRefreshTokens,
    oauthResources,
    tags,
    users,
} from "../db/schema";
import { env } from "../env";

export const MCP_RESOURCE = `${env.baseUrl}/mcp`;
export const READ_SCOPE = "lofit:read";
export const TRIPS_SCOPE = "lofit:trips";

export const auth = betterAuth({
    appName: "lofit",
    secret: env.authSecret,
    baseURL: env.baseUrl,
    basePath: "/api/auth",
    disabledPaths: ["/token"],
    trustedOrigins: env.trustedOrigins,
    database: drizzleAdapter(db, {
        provider: "pg",
        schema: {
            user: users,
            session: authSessions,
            account: authAccounts,
            verification: authVerifications,
            jwks: authJwks,
            oauthClient: oauthClients,
            oauthResource: oauthResources,
            oauthClientResource: oauthClientResources,
            oauthRefreshToken: oauthRefreshTokens,
            oauthAccessToken: oauthAccessTokens,
            oauthConsent: oauthConsents,
            oauthClientAssertion: oauthClientAssertions,
        },
    }),
    session: { expiresIn: 90 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
    emailAndPassword: { enabled: true },
    user: {
        deleteUser: { enabled: true },
        additionalFields: {
            currency: {
                type: "string",
                required: false,
                defaultValue: EURO,
                input: true,
                validator: { input: z.enum(CURRENCIES) },
            },
        },
    },
    databaseHooks: {
        user: {
            create: {
                after: async (user) => {
                    await db.insert(groups).values(
                        DEFAULT_GROUP_NAMES.map((name, position) => ({
                            userId: user.id,
                            name,
                            position,
                            invests: name === INVESTMENTS_GROUP,
                        })),
                    );

                    await db.insert(tags).values(
                        DEFAULT_TAGS.map(({ name, kind }, position) => ({
                            userId: user.id,
                            name,
                            kind,
                            position,
                        })),
                    );
                },
            },
        },
    },
    rateLimit: {
        customRules: {
            "/sign-in/email": { window: 60, max: 10 },
            "/sign-up/email": { window: 3600, max: 5 },
        },
    },
    advanced: {
        database: { generateId: "uuid" },
        ipAddress: { ipAddressHeaders: [env.clientIpHeader] },
    },
    plugins: [
        bearer(),
        expo(),
        jwt({ disableSettingJwtHeader: true }),
        oauthProvider({
            loginPage: `${env.webUrl}/consent`,
            consentPage: `${env.webUrl}/consent`,
            scopes: ["offline_access", READ_SCOPE, TRIPS_SCOPE],
            grantTypes: ["authorization_code", "refresh_token"],
            resources: [{ identifier: MCP_RESOURCE, name: "lofit", allowedScopes: ["offline_access", READ_SCOPE, TRIPS_SCOPE] }],
            clientRegistrationDefaultResources: [MCP_RESOURCE],
            allowDynamicClientRegistration: true,
            allowUnauthenticatedClientRegistration: true,
        }) as unknown as BetterAuthPlugin,
    ],
});
