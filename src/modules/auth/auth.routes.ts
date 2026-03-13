import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import bcrypt from "bcryptjs";
import { getPool } from "@/db/neon";
import type { Bindings } from "@/types/env";
import { loginSchema, refreshSchema, signupSchema } from "./auth.schema";
import { refreshExpiresAt, sha256, signAccessToken, signRefreshToken, verifyToken } from "./auth.utils";
import { requireAuth } from "./requireAuth";

const auth = new Hono<{ Bindings: Bindings }>();

auth.post("/signup", zValidator("json", signupSchema), async (c) => {
    const { email, password, fullName } = c.req.valid("json");
    const pool = getPool(c.env.DATABASE_URL);

    const exists = await pool.query(`select id from users where email = $1 limit 1`, [email]);
    if (exists.rowCount) {
        return c.json({ success: false, error: { code: "EMAIL_EXISTS", message: "Email already registered" } }, 409);
    }

    const hash = await bcrypt.hash(password, 10);
    const created = await pool.query(
        `insert into users (email, full_name, role, password_hash, is_active)
         values ($1, $2, $3, $4, true)
         returning id, email, full_name, role`,
        [email, fullName, "writer", hash],
    );

    return c.json({ success: true, data: { user: created.rows[0] } }, 201);
});

auth.get("/me", requireAuth, async (c) => {
    const payload = c.get("authUser");
    const pool = getPool(c.env.DATABASE_URL);

    const userRes = await pool.query(`select id, email, full_name, role, is_active from users where id = $1 limit 1`, [
        payload.sub,
    ]);

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
        return c.json({ success: false, error: { code: "USER_DISABLED", message: "User unavailable" } }, 401);
    }

    return c.json({ success: true, data: { user } });
});

auth.post("/login", zValidator("json", loginSchema), async (c) => {
    const { email, password } = c.req.valid("json");
    const pool = getPool(c.env.DATABASE_URL);

    const userRes = await pool.query(
        `select id, email, full_name, role, password_hash, is_active
        from users where email = $1 limit 1`,
        [email],
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
        return c.json(
            { success: false, error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } },
            401,
        );
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
        return c.json(
            { success: false, error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } },
            401,
        );
    }

    const sessionRes = await pool.query(
        `insert into auth_sessions (user_id, refresh_token_hash, user_agent, ip_address, expires_at)
            values ($1, '', $2, $3, $4)
            returning id`,
        [user.id, c.req.header("user-agent") ?? null, c.req.header("cf-connecting-ip") ?? null, refreshExpiresAt()],
    );
    const sessionId = sessionRes.rows[0].id as string;

    const accessToken = signAccessToken({
        userId: user.id,
        role: user.role,
        email: user.email,
        secret: c.env.JWT_SECRET,
    });

    const refreshToken = signRefreshToken({
        userId: user.id,
        role: user.role,
        email: user.email,
        sessionId,
        secret: c.env.JWT_SECRET,
    });

    await pool.query(`update auth_sessions set refresh_token_hash = $1 where id = $2`, [
        sha256(refreshToken),
        sessionId,
    ]);

    return c.json({
        success: true,
        data: {
            accessToken,
            refreshToken,
            user: { id: user.id, email: user.email, name: user.full_name, role: user.role },
        },
    });
});

auth.post("/refresh", zValidator("json", refreshSchema), async (c) => {
    const { refreshToken } = c.req.valid("json");
    const pool = getPool(c.env.DATABASE_URL);

    try {
        const payload = verifyToken(refreshToken, c.env.JWT_SECRET);
        if (!payload.sid || !payload.sub) {
            return c.json({ success: false, error: { code: "INVALID_TOKEN", message: "Invalid refresh token" } }, 401);
        }

        const sessRes = await pool.query(
            `select id, user_id, expires_at, revoked_at, refresh_token_hash
        from auth_sessions where id = $1 limit 1`,
            [payload.sid],
        );

        const session = sessRes.rows[0];
        if (!session)
            return c.json({ success: false, error: { code: "INVALID_SESSION", message: "Session not found" } }, 401);
        if (session.revoked_at)
            return c.json({ success: false, error: { code: "REVOKED_SESSION", message: "Session revoked" } }, 401);
        if (new Date(session.expires_at).getTime() < Date.now()) {
            return c.json({ success: false, error: { code: "SESSION_EXPIRED", message: "Session expired" } }, 401);
        }

        if (session.refresh_token_hash !== sha256(refreshToken)) {
            return c.json({ success: false, error: { code: "TOKEN_MISMATCH", message: "Token mismatch" } }, 401);
        }

        const userRes = await pool.query(
            `select id, email, full_name, role, is_active from users where id = $1 limit 1`,
            [session.user_id],
        );
        const user = userRes.rows[0];
        if (!user || !user.is_active) {
            return c.json({ success: false, error: { code: "USER_DISABLED", message: "User unavailable" } }, 401);
        }

        const newAccessToken = signAccessToken({
            userId: user.id,
            role: user.role,
            email: user.email,
            secret: c.env.JWT_SECRET,
        });

        const newRefreshToken = signRefreshToken({
            userId: user.id,
            role: user.role,
            email: user.email,
            sessionId: session.id,
            secret: c.env.JWT_SECRET,
        });

        await pool.query(
            `update auth_sessions
                set refresh_token_hash = $1, expires_at = $2
                where id = $3`,
            [sha256(newRefreshToken), refreshExpiresAt(), session.id],
        );

        return c.json({
            success: true,
            data: {
                accessToken: newAccessToken,
                refreshToken: newRefreshToken,
            },
        });
    } catch {
        return c.json({ success: false, error: { code: "INVALID_TOKEN", message: "Invalid refresh token" } }, 401);
    }
});

auth.post("/logout", zValidator("json", refreshSchema), async (c) => {
    const { refreshToken } = c.req.valid("json");
    const pool = getPool(c.env.DATABASE_URL);

    try {
        const payload = verifyToken(refreshToken, c.env.JWT_SECRET);
        if (!payload.sid) {
            return c.json({ success: false, error: { code: "INVALID_TOKEN", message: "Invalid token" } }, 401);
        }

        await pool.query(`update auth_sessions set revoked_at = now() where id = $1`, [payload.sid]);
        return c.json({ success: true, data: { loggedOut: true } });
    } catch {
        return c.json({ success: false, error: { code: "INVALID_TOKEN", message: "Invalid token" } }, 401);
    }
});

export default auth;
