import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import type { Bindings } from "@/types/env";
import { getPool } from "@/db/neon";
import { requireAuth } from "./requireAuth";

const notifications = new Hono<{ Bindings: Bindings }>();

const subscribeSchema = z.object({
    endpoint: z.string().url(),
    p256dh: z.string().min(10),
    auth: z.string().min(6),
});

async function ensureTables(dbUrl: string) {
    const pool = getPool(dbUrl);
    await pool.query(`
    create table if not exists push_subscriptions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references users(id) on delete cascade,
      endpoint text not null unique,
      p256dh text not null,
      auth text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  `);
}

notifications.post("/subscribe", requireAuth, zValidator("json", subscribeSchema), async (c) => {
    const payload = c.get("authUser");
    const body = c.req.valid("json");
    const pool = getPool(c.env.DATABASE_URL);

    await ensureTables(c.env.DATABASE_URL);

    await pool.query(
        `insert into push_subscriptions (user_id, endpoint, p256dh, auth)
     values ($1, $2, $3, $4)
     on conflict (endpoint)
     do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now()`,
        [payload.sub, body.endpoint, body.p256dh, body.auth],
    );

    return c.json({ success: true, data: { subscribed: true } });
});

notifications.get("/subscriptions", requireAuth, async (c) => {
    const payload = c.get("authUser");
    const pool = getPool(c.env.DATABASE_URL);
    await ensureTables(c.env.DATABASE_URL);

    const rows = await pool.query(
        `select id, endpoint, created_at, updated_at from push_subscriptions where user_id = $1 order by updated_at desc`,
        [payload.sub],
    );

    return c.json({ success: true, data: rows.rows });
});

notifications.delete("/subscriptions/:id", requireAuth, async (c) => {
    const payload = c.get("authUser");
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);
    await ensureTables(c.env.DATABASE_URL);

    await pool.query(`delete from push_subscriptions where id = $1 and user_id = $2`, [id, payload.sub]);
    return c.json({ success: true, data: { removed: true } });
});

notifications.delete("/subscriptions", requireAuth, async (c) => {
    const payload = c.get("authUser");
    const pool = getPool(c.env.DATABASE_URL);
    await ensureTables(c.env.DATABASE_URL);

    const result = await pool.query(`delete from push_subscriptions where user_id = $1`, [payload.sub]);
    return c.json({ success: true, data: { removed: result.rowCount ?? 0 } });
});

notifications.post("/test", requireAuth, async (c) => {
    const payload = c.get("authUser");
    const pool = getPool(c.env.DATABASE_URL);
    await ensureTables(c.env.DATABASE_URL);

    if (!c.env.VAPID_PUBLIC_KEY || !c.env.VAPID_PRIVATE_KEY || !c.env.VAPID_SUBJECT) {
        return c.json(
            {
                success: false,
                error: {
                    code: "MISSING_VAPID_CONFIG",
                    message: "Missing VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT",
                },
            },
            500,
        );
    }

    const rows = await pool.query(`select id, endpoint, p256dh, auth from push_subscriptions where user_id = $1`, [
        payload.sub,
    ]);

    if (!rows.rowCount) {
        return c.json(
            { success: false, error: { code: "NO_SUBSCRIPTIONS", message: "No push subscriptions for this user" } },
            400,
        );
    }

    const webPush = await import("web-push");
    webPush.default.setVapidDetails(c.env.VAPID_SUBJECT, c.env.VAPID_PUBLIC_KEY, c.env.VAPID_PRIVATE_KEY);

    const message = JSON.stringify({
        title: "NOBAR Test Notification",
        body: "Push notification is working 🎉",
        url: "/",
    });

    let sent = 0;
    let failed = 0;

    for (const sub of rows.rows) {
        const subscription = {
            endpoint: sub.endpoint,
            keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
            },
        };

        try {
            await webPush.default.sendNotification(subscription, message);
            sent += 1;
        } catch (error: any) {
            failed += 1;
            const statusCode = Number(error?.statusCode || 0);
            if (statusCode === 404 || statusCode === 410) {
                await pool.query(`delete from push_subscriptions where id = $1`, [sub.id]);
            }
        }
    }

    return c.json({ success: true, data: { sent, failed } });
});

export default notifications;
