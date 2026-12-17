import { zValidator } from "@hono/zod-validator";
import { insightRequestSchema } from "@lofit/domain/schemas";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/session";
import { invalidBody } from "../http";
import { listInsights, requestInsights } from "../insights/run";

export const insightsRoute = new Hono<AuthEnv>()
    .get("/", async (c) => c.json(await listInsights(c.var.userId)))
    .post(
        "/",
        zValidator("json", insightRequestSchema, (result, c) => {
            if (!result.success) return invalidBody(c, result.error.issues);
        }),
        async (c) => c.json(await requestInsights(c.var.userId, c.var.currency, c.req.valid("json")), 202),
    );
