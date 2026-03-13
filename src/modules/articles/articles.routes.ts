import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { getPool } from "@/db/neon";
import type { Bindings } from "@/types/env";
import { createArticleSchema, updateArticleSchema, listArticlesQuerySchema } from "./articles.schema";
import { requireAuth } from "@/modules/auth/requireAuth";
import { requireRole } from "@/modules/auth/requireRole";

const scheduleSchema = z.object({
    scheduledAt: z.string().datetime(),
});

const articles = new Hono<{ Bindings: Bindings }>();

// GET /v1/articles
articles.get("/", zValidator("query", listArticlesQuerySchema), async (c) => {
    const { page, limit, status, category, articleType, leagueId, fixtureId, teamId, q, sort } = c.req.valid("query");
    const offset = (page - 1) * limit;
    const pool = getPool(c.env.DATABASE_URL);

    const where: string[] = ["deleted_at is null"];
    const params: unknown[] = [];

    if (status) {
        params.push(status);
        where.push(`status = $${params.length}`);
    }

    if (category) {
        params.push(category);
        where.push(`category_id::text = $${params.length}`);
    }

    if (articleType) {
        params.push(articleType);
        where.push(`article_type = $${params.length}`);
    }

    if (leagueId) {
        params.push(leagueId);
        where.push(`league_id = $${params.length}`);
    }

    if (fixtureId) {
        params.push(fixtureId);
        where.push(`fixture_id = $${params.length}`);
    }

    if (teamId) {
        params.push(teamId);
        where.push(`team_id = $${params.length}`);
    }

    if (q) {
        params.push(`%${q}%`);
        where.push(`(title ilike $${params.length} or excerpt ilike $${params.length})`);
    }

    const orderBy =
        sort === "oldest"
            ? "created_at asc"
            : sort === "popular"
              ? "view_count desc, created_at desc"
              : "published_at desc nulls last, created_at desc";

    const whereSql = `where ${where.join(" and ")}`;

    const countSql = `select count(*)::int as total from articles ${whereSql}`;
    const listSql = `
    select id, title, slug, excerpt, cover_image_url, status, article_type, league_id, fixture_id, team_id, published_at, view_count, created_at
    from articles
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

// GET /v1/articles/:slug
articles.get("/:slug", async (c) => {
    const slug = c.req.param("slug");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    select id, title, slug, excerpt, content, cover_image_url, source_name, source_url,
           status, article_type, league_id, fixture_id, team_id,
           author_id, editor_id, category_id, published_at, scheduled_at, created_at, updated_at
    from articles
    where slug = $1 and deleted_at is null
    limit 1
    `,
        [slug],
    );

    if (!res.rows.length) {
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
    }

    return c.json({ success: true, data: res.rows[0] });
});

// POST /v1/articles (writer+)
articles.post(
    "/",
    requireAuth,
    requireRole("writer", "editor", "admin"),
    zValidator("json", createArticleSchema),
    async (c) => {
        const body = c.req.valid("json");
        const pool = getPool(c.env.DATABASE_URL);
        const authUser = c.get("authUser");

        const canPublish = authUser.role === "editor" || authUser.role === "admin";
        const status = body.status === "published" && canPublish ? "published" : body.status;
        const publishedAt = status === "published" ? new Date().toISOString() : null;

        const res = await pool.query(
            `
    insert into articles (
      title, slug, excerpt, content, cover_image_url, source_name, source_url,
      status, article_type, league_id, fixture_id, team_id,
      author_id, category_id, published_at
    )
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    returning id, title, slug, status, article_type, league_id, fixture_id, team_id, published_at, created_at
    `,
            [
                body.title,
                body.slug,
                body.excerpt ?? null,
                body.content,
                body.coverImageUrl ?? null,
                body.sourceName ?? null,
                body.sourceUrl ?? null,
                status,
                body.articleType ?? null,
                body.leagueId ?? null,
                body.fixtureId ?? null,
                body.teamId ?? null,
                authUser.sub,
                body.categoryId ?? null,
                publishedAt,
            ],
        );

        return c.json({ success: true, data: res.rows[0] }, 201);
    },
);

// PATCH /v1/articles/:id (writer+)
articles.patch(
    "/:id",
    requireAuth,
    requireRole("writer", "editor", "admin"),
    zValidator("json", updateArticleSchema),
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

        if (body.title !== undefined) push("title", body.title);
        if (body.slug !== undefined) push("slug", body.slug);
        if (body.excerpt !== undefined) push("excerpt", body.excerpt);
        if (body.content !== undefined) push("content", body.content);
        if (body.coverImageUrl !== undefined) push("cover_image_url", body.coverImageUrl);
        if (body.sourceName !== undefined) push("source_name", body.sourceName);
        if (body.sourceUrl !== undefined) push("source_url", body.sourceUrl);
        if (body.categoryId !== undefined) push("category_id", body.categoryId);
        if (body.articleType !== undefined) push("article_type", body.articleType);
        if (body.leagueId !== undefined) push("league_id", body.leagueId);
        if (body.fixtureId !== undefined) push("fixture_id", body.fixtureId);
        if (body.teamId !== undefined) push("team_id", body.teamId);

        if (body.status !== undefined) {
            const authUser = c.get("authUser");
            const canPublish = authUser.role === "editor" || authUser.role === "admin";
            const safeStatus = body.status === "published" && !canPublish ? "review" : body.status;

            push("status", safeStatus);
            if (safeStatus === "published") push("published_at", new Date().toISOString());
            if (safeStatus !== "published") push("published_at", null);
        }

        if (!fields.length) {
            return c.json({ success: false, error: { code: "VALIDATION_ERROR", message: "No fields to update" } }, 400);
        }

        values.push(id);

        const res = await pool.query(
            `
    update articles
    set ${fields.join(", ")}, updated_at = now()
    where id = $${values.length} and deleted_at is null
    returning id, title, slug, status, article_type, league_id, fixture_id, team_id, published_at, updated_at
    `,
            values,
        );

        if (!res.rows.length) {
            return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
        }

        return c.json({ success: true, data: res.rows[0] });
    },
);

// POST /v1/articles/:id/submit-review (writer+)
articles.post("/:id/submit-review", requireAuth, requireRole("writer", "editor", "admin"), async (c) => {
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    update articles
    set status='review', updated_at=now()
    where id=$1 and deleted_at is null
    returning id, status, updated_at
    `,
        [id],
    );

    if (!res.rows.length)
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
    return c.json({ success: true, data: res.rows[0] });
});

// POST /v1/articles/:id/publish (editor/admin)
articles.post("/:id/publish", requireAuth, requireRole("editor", "admin"), async (c) => {
    const id = c.req.param("id");
    const authUser = c.get("authUser");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    update articles
    set status='published', published_at=now(), scheduled_at=null, editor_id=$2, updated_at=now()
    where id=$1 and deleted_at is null
    returning id, status, published_at
    `,
        [id, authUser.sub],
    );

    if (!res.rows.length)
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
    return c.json({ success: true, data: res.rows[0] });
});

// POST /v1/articles/:id/unpublish (editor/admin)
articles.post("/:id/unpublish", requireAuth, requireRole("editor", "admin"), async (c) => {
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    update articles
    set status='draft', published_at=null, updated_at=now()
    where id=$1 and deleted_at is null
    returning id, status
    `,
        [id],
    );

    if (!res.rows.length)
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
    return c.json({ success: true, data: res.rows[0] });
});

// POST /v1/articles/:id/schedule (editor/admin)
articles.post(
    "/:id/schedule",
    requireAuth,
    requireRole("editor", "admin"),
    zValidator("json", scheduleSchema),
    async (c) => {
        const id = c.req.param("id");
        const { scheduledAt } = c.req.valid("json");
        const pool = getPool(c.env.DATABASE_URL);

        const res = await pool.query(
            `
    update articles
    set status='review', scheduled_at=$2, updated_at=now()
    where id=$1 and deleted_at is null
    returning id, status, scheduled_at
    `,
            [id, new Date(scheduledAt).toISOString()],
        );

        if (!res.rows.length)
            return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
        return c.json({ success: true, data: res.rows[0] });
    },
);

// POST /v1/articles/:id/restore (editor/admin)
articles.post("/:id/restore", requireAuth, requireRole("editor", "admin"), async (c) => {
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    update articles
    set deleted_at=null, updated_at=now()
    where id=$1 and deleted_at is not null
    returning id, slug, status
    `,
        [id],
    );

    if (!res.rows.length)
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Deleted article not found" } }, 404);
    return c.json({ success: true, data: res.rows[0] });
});

// DELETE /v1/articles/:id (admin, soft delete)
articles.delete("/:id", requireAuth, requireRole("admin"), async (c) => {
    const id = c.req.param("id");
    const pool = getPool(c.env.DATABASE_URL);

    const res = await pool.query(
        `
    update articles
    set deleted_at = now(), updated_at = now()
    where id = $1 and deleted_at is null
    returning id
    `,
        [id],
    );

    if (!res.rows.length) {
        return c.json({ success: false, error: { code: "NOT_FOUND", message: "Article not found" } }, 404);
    }

    return c.json({ success: true, data: { id, deleted: true } });
});

export default articles;
