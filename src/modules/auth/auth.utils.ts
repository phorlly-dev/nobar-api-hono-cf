import jwt from "jsonwebtoken"
import crypto from "node:crypto"
import type { JwtPayload, UserRole } from "./auth.types"

const ACCESS_TTL = "15m"
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 days

export function signAccessToken(input: {
    userId: string
    role: UserRole
    email: string
    secret: string
}) {
    return jwt.sign(
        { sub: input.userId, role: input.role, email: input.email } satisfies JwtPayload,
        input.secret,
        { expiresIn: ACCESS_TTL }
    )
}

export function signRefreshToken(input: {
    userId: string
    role: UserRole
    email: string
    sessionId: string
    secret: string
}) {
    return jwt.sign(
        { sub: input.userId, role: input.role, email: input.email, sid: input.sessionId } satisfies JwtPayload,
        input.secret,
        { expiresIn: REFRESH_TTL_SECONDS }
    )
}

export function verifyToken(token: string, secret: string) {
    return jwt.verify(token, secret) as JwtPayload
}

export function sha256(value: string) {
    return crypto.createHash("sha256").update(value).digest("hex")
}

export function refreshExpiresAt() {
    const d = new Date()
    d.setDate(d.getDate() + 7)
    return d.toISOString()
}