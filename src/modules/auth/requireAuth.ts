import { createMiddleware } from "hono/factory"
import type { Bindings } from "@/types/env"
import { verifyToken } from "@/modules/auth/auth.utils"
import type { JwtPayload } from "@/modules/auth/auth.types"

export type AppVariables = {
    authUser: JwtPayload
}

export const requireAuth = createMiddleware<{
    Bindings: Bindings
    Variables: AppVariables
}>(async (c, next) => {
    const auth = c.req.header("authorization")
    const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null

    if (!token) {
        return c.json({ success: false, error: { code: "UNAUTHORIZED", message: "Missing token" } }, 401)
    }

    try {
        const payload = verifyToken(token, c.env.JWT_SECRET)
        c.set("authUser", payload)
        await next()
    } catch {
        return c.json({ success: false, error: { code: "UNAUTHORIZED", message: "Invalid token" } }, 401)
    }
})