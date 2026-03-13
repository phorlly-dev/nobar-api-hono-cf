import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { getPool } from "@/db/neon";
import type { Bindings } from "@/types/env";
import { requireAuth } from "@/modules/auth/requireAuth";
import { requireRole } from "@/modules/auth/requireRole";
import { createTransferSchema, listTransfersQuerySchema, updateTransferSchema } from "./transfers.schema";

const transfers = new Hono<{ Bindings: Bindings }>();

// GET /v1/transfers
transfers.get("/", zValidator("query", listTransfersQuerySchema), async (c) => {
    const { page, limit, status, type, club, q, sort } = c.req.valid("query");
    const offset = (page - 1) * limit;
    const pool = getPool(c.env.DATABASE_URL);

    const where: string[] = [];
    const params: unknown[] = [];

    if (status) {
        params.push(status);
        where.push(`t.status = $${params.length}`);
    }

    if (type) {
        params.push(type);
        where.push(`t.transfer_type = $${params.length}`);
    }

    if (club) {
        params.push(`%${club}%`);
        where.push(`(coalesce(fc.name, '') ilike $${params.length} or coalesce(tc.name, '') ilike $${params.length})`);
    }

    if (q) {
        params.push(`%${q}%`);
        where.push(`p.full_name ilike $${params.length}`);
    }

    const whereSql = where.length ? `where ${where.join(" and ")}` : "";

    const orderBy =
        sort === "oldest"
            ? "t.transfer_date asc nulls last, t.created_at asc"
            : sort === "trend"
              ? "t.trend_percent desc, t.created_at desc"
              : "t.transfer_date desc nulls last, t.created_at desc";

    const countSql = `
    select count(*)::int as total
    from transfers t
    left join players p on p.id = t.player_id
    left join clubs fc on fc.id = t.from_club_id
    left join clubs tc on tc.id = t.to_club_id
    ${whereSql}
  `;

    const listSql = `
    select
      t.id,
      t.transfer_type,
      t.status,
      t.fee_eur,
      t.fee_text,
      t.market_value_eur,
      t.trend_percent,
      t.window,
      t.transfer_date,
      t.source_url,
      t.notes,
      t.created_at,
      p.id as player_id,
      p.full_name as player_name,
      p.image_url as player_image,
      fc.id as from_club_id,
      fc.name as from_club_name,
      tc.id as to_club_id,
      tc.name as to_club_name
    from transfers t
    left join players p on p.id = t.player_id
    left join clubs fc on fc.id = t.from_club_id
    left join clubs tc on tc.id = t.to_club_id
    ${whereSql}
    order by ${orderBy}
    limit $${params.length + 1} offset $${params.length + 2}
  `;

    const countRes = await pool.query(countSql, params);
    const listRes = await pool.query(listSql, [...params, limit, offset]);

    return c.json({
        success: true,
        data: listRes.rows,
        meta: { page, limit, total: countRes.rows[0].total },
    });
});

// GET /v1/transfers/:id
transfers.get("/:id", async (c) => {
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    select
      t.*,
      p.full_name as player_name,
      p.image_url as player_image,
      fc.name as from_club_name,
      tc.name as to_club_name
    from transfers t
    left join players p on p.id = t.player_id
    left join clubs fc on fc.id = t.from_club_id
    left join clubs tc on tc.id = t.to_club_id
    where t.id = $1
    limit 1
    `,
        [id],
    );

    if (!res.rows.length) {
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Transfer not found" } }, 404);
    }

    return c.json({ success: true, data: res.rows[0] });
});

// POST /v1/transfers (editor/admin)
transfers.post(
    "/",
    requireAuth,
    requireRole("editor", "admin"),
    zValidator("json", createTransferSchema),
    async (c) => {
        const body = c.req.valid("json");
        const pool = getPool(c.env.DATABASE_URL);

        const res = await pool.query(
            `
    insert into transfers (
      player_id, from_club_id, to_club_id, transfer_type, status,
      fee_eur, fee_text, market_value_eur, trend_percent,
      window, transfer_date, source_url, notes
    )
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    returning id, player_id, transfer_type, status, transfer_date, created_at
    `,
            [
                body.playerId,
                body.fromClubId ?? null,
                body.toClubId ?? null,
                body.transferType,
                body.status,
                body.feeEur ?? null,
                body.feeText ?? null,
                body.marketValueEur ?? null,
                body.trendPercent,
                body.window ?? null,
                body.transferDate ?? null,
                body.sourceUrl ?? null,
                body.notes ?? null,
            ],
        );

        return c.json({ success: true, data: res.rows[0] }, 201);
    },
);

// PATCH /v1/transfers/:id (editor/admin)
transfers.patch(
    "/:id",
    requireAuth,
    requireRole("editor", "admin"),
    zValidator("json", updateTransferSchema),
    async (c) => {
        const id = c.req.param("id");
        const body = c.req.valid("json");
        const pool = getPool(c.env.DATABASE_URL);

        const fields: string[] = [];
        const values: unknown[] = [];

        const push = (col: string, val: unknown) => {
            values.push(val);
            fields.push(`${col} = $${values.length}`);
        };

        if (body.playerId !== undefined) push("player_id", body.playerId);
        if (body.fromClubId !== undefined) push("from_club_id", body.fromClubId);
        if (body.toClubId !== undefined) push("to_club_id", body.toClubId);
        if (body.transferType !== undefined) push("transfer_type", body.transferType);
        if (body.status !== undefined) push("status", body.status);
        if (body.feeEur !== undefined) push("fee_eur", body.feeEur);
        if (body.feeText !== undefined) push("fee_text", body.feeText);
        if (body.marketValueEur !== undefined) push("market_value_eur", body.marketValueEur);
        if (body.trendPercent !== undefined) push("trend_percent", body.trendPercent);
        if (body.window !== undefined) push("window", body.window);
        if (body.transferDate !== undefined) push("transfer_date", body.transferDate);
        if (body.sourceUrl !== undefined) push("source_url", body.sourceUrl);
        if (body.notes !== undefined) push("notes", body.notes);

        if (!fields.length) {
            return c.json({ success: false, error: { code: "VALIDATION_ERROR", message: "No fields to update" } }, 400);
        }

        values.push(id);

        const res = await pool.query(
            `
    update transfers
    set ${fields.join(", ")}, updated_at = now()
    where id = $${values.length}
    returning id, player_id, transfer_type, status, transfer_date, updated_at
    `,
            values,
        );

        if (!res.rows.length) {
            return c.json({ success: false, error: { code: "NOT_FOUND", message: "Transfer not found" } }, 404);
        }

        return c.json({ success: true, data: res.rows[0] });
    },
);

// DELETE /v1/transfers/:id (admin)
transfers.delete("/:id", requireAuth, requireRole("admin"), async (c) => {
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(`delete from transfers where id = $1 returning id`, [id]);

    if (!res.rows.length) {
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Transfer not found" } }, 404);
    }

    return c.json({ success: true, data: { id, deleted: true } });
});

export default transfers;
