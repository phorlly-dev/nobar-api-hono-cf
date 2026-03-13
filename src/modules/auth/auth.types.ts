export type UserRole = "admin" | "editor" | "writer"

export type JwtPayload = {
    sub: string
    role: UserRole
    email: string
    sid?: string
    exp?: number
    iat?: number
}