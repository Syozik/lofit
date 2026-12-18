import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { auth } from "./auth/auth";
import { guardSignIn } from "./auth/lockout";
import { requireSession } from "./auth/session";
import type { AuthEnv } from "./auth/session";
import { connection } from "./db/client";
import { registerClient } from "./mcp/register";
import { accountsRoute } from "./routes/accounts";
import { budgetsRoute } from "./routes/budgets";
import { connectionsRoute } from "./routes/connections";
import { groupsRoute } from "./routes/groups";
import { holdingsRoute } from "./routes/holdings";
import { importsRoute } from "./routes/imports";
import { insightsRoute } from "./routes/insights";
import { portfolioRoute } from "./routes/portfolio";
import { pricesRoute } from "./routes/prices";
import { ratesRoute } from "./routes/rates";
import { recurringRoute } from "./routes/recurring";
import { recurringBuysRoute } from "./routes/recurringBuys";
import { settingsRoute } from "./routes/settings";
import { snapshotsRoute } from "./routes/snapshots";
import { tagsRoute } from "./routes/tags";
import { transactionsRoute } from "./routes/transactions";
import { linkRoute } from "./routes/link";
import { sharedTripsRoute, tripsRoute } from "./routes/trips";

const resources = new Hono<AuthEnv>()
    .use(requireSession)
    .route("/accounts", accountsRoute)
    .route("/holdings", holdingsRoute)
    .route("/portfolio", portfolioRoute)
    .route("/transactions", transactionsRoute)
    .route("/tags", tagsRoute)
    .route("/groups", groupsRoute)
    .route("/budgets", budgetsRoute)
    .route("/snapshots", snapshotsRoute)
    .route("/settings", settingsRoute)
    .route("/rates", ratesRoute)
    .route("/recurring", recurringRoute)
    .route("/recurring-buys", recurringBuysRoute)
    .route("/prices", pricesRoute)
    .route("/imports", importsRoute)
    .route("/insights", insightsRoute)
    .route("/trips", tripsRoute)
    .route("/connections", connectionsRoute);

export const app = new Hono()
    .basePath("/api")
    .post("/auth/sign-in/email", (c) => guardSignIn(c, auth.handler))
    .post("/auth/oauth2/register", (c) => registerClient(c, auth.handler))
    .on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
    .get("/health", async (c) => {
        await connection`select 1`;
        return c.json({ ok: true });
    })
    .route("/shared-trips", sharedTripsRoute)
    .route("/link", linkRoute)
    .route("/", resources);

app.onError((error, c) => {
    if (error instanceof HTTPException) {
        return c.json({ error: error.message }, error.status);
    }
    console.error(error);
    return c.json({ error: "Internal server error" }, 500);
});

export type AppType = typeof app;
