import { createMiddleware } from "hono/factory"
import type { UserRole } from "@/modules/auth/auth.types"

export const requireRole = (...roles: UserRole[]) =>
    createMiddleware(async (c, next) => {
        const user = c.get("authUser") as { role?: UserRole } | undefined

        if (!user?.role) {
            return c.json({ success: false, error: { code: "UNAUTHORIZED", message: "Missing auth context" } }, 401)
        }

        if (!roles.includes(user.role)) {
            return c.json({ success: false, error: { code: "FORBIDDEN", message: "Insufficient role" } }, 403)
        }

        await next()
    })