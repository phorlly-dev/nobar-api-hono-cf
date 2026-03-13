import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { bodyLimit } from "hono/body-limit";
import type { Bindings } from "@/types/env";
import authRoutes from "@/modules/auth/auth.routes";
import articlesRoutes from "@/modules/articles/articles.routes";
import transfersRoutes from "@/modules/transfers/transfers.routes";
import footballRoutes from "@/modules/football/football.routes";
import { requireAuth } from "@/modules/auth/requireAuth";
import { requireRole } from "@/modules/auth/requireRole";
import { apiContract } from "@/contracts/api-contract";
import { fail } from "@/utils/api-response";
import { rateLimit } from "@/middlewares/rateLimit";
import { getPool } from "@/db/neon";
import { getUsage } from "@/modules/football/apiFootball";
import notificationsRoutes from "@/modules/auth/notifications.routes";

const app = new Hono<{ Bindings: Bindings }>();

app.use("*", secureHeaders());
app.use(
    "/v1/*",
    cors({
        origin: "*", // TODO: lock to your frontend domain in production
        allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Content-Type", "Authorization"],
        maxAge: 86400,
    }),
);
app.use("/v1/*", bodyLimit({ maxSize: 1024 * 1024 * 2 })); // 2MB
app.use("/v1/auth/*", rateLimit({ keyPrefix: "auth", max: 20, windowMs: 60_000 }));
app.use("/v1/articles/*", rateLimit({ keyPrefix: "articles", max: 120, windowMs: 60_000 }));
app.use("/v1/transfers/*", rateLimit({ keyPrefix: "transfers", max: 120, windowMs: 60_000 }));
app.use("/v1/football/*", rateLimit({ keyPrefix: "football", max: 180, windowMs: 60_000 }));

app.get("/v1/health", (c) => c.json({ success: true, data: { ok: true } }));

app.get("/v1/system-health", async (c) => {
    const startedAt = new Date(Date.now() - Math.floor(performance.now())).toISOString();

    let db: { ok: boolean; latencyMs?: number; error?: string } = { ok: false };
    const dbStart = Date.now();
    try {
        const pool = getPool(c.env.DATABASE_URL);
        await pool.query("select 1 as ok");
        db = { ok: true, latencyMs: Date.now() - dbStart };
    } catch (error) {
        db = {
            ok: false,
            error: error instanceof Error ? error.message : "DB check failed",
            latencyMs: Date.now() - dbStart,
        };
    }

    const usage = getUsage();
    const dailyLimit = c.env.API_FOOTBALL_DAILY_LIMIT ?? 7000;

    const status = db.ok ? "healthy" : "degraded";

    return c.json({
        success: true,
        data: {
            status,
            service: "nobar-api-hono-cf",
            timestamp: new Date().toISOString(),
            uptimeMs: Math.floor(performance.now()),
            startedAt,
            env: {
                hasDatabaseUrl: Boolean(c.env.DATABASE_URL),
                hasJwtSecret: Boolean(c.env.JWT_SECRET),
                hasApiFootballKey: Boolean(c.env.API_FOOTBALL_KEY),
            },
            checks: {
                database: db,
            },
            apiFootball: {
                day: usage.day,
                used: usage.count,
                dailyLimit,
                remaining: Math.max(0, dailyLimit - usage.count),
            },
        },
    });
});

app.get("/v1/contract", (c) => c.json({ success: true, data: apiContract }));

app.route("/v1/auth", authRoutes);
app.route("/v1/notifications", notificationsRoutes);
app.route("/v1/articles", articlesRoutes);
app.route("/v1/transfers", transfersRoutes);
app.route("/v1/football", footballRoutes);

app.post("/v1/admin/ping", requireAuth, requireRole("admin"), (c) =>
    c.json({ success: true, data: { ok: true, role: "admin" } }),
);

app.notFound((c) => c.json(fail("NOT_FOUND", "Route not found"), 404));

app.onError((err, c) => {
    console.error(err);
    return c.json(fail("INTERNAL_ERROR", "Internal server error"), 500);
});

export default app;
