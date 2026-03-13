import { createMiddleware } from "hono/factory"

type Bucket = {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

export const rateLimit = (opts?: { windowMs?: number; max?: number; keyPrefix?: string }) => {
  const windowMs = opts?.windowMs ?? 60_000
  const max = opts?.max ?? 60
  const keyPrefix = opts?.keyPrefix ?? "global"

  return createMiddleware(async (c, next) => {
    const ip = c.req.header("cf-connecting-ip") ?? "unknown"
    const key = `${keyPrefix}:${ip}`
    const now = Date.now()

    const current = buckets.get(key)
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs })
      await next()
      return
    }

    if (current.count >= max) {
      const retryAfter = Math.ceil((current.resetAt - now) / 1000)
      c.header("Retry-After", String(retryAfter))
      return c.json(
        {
          success: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Retry in ${retryAfter}s`,
          },
        },
        429
      )
    }

    current.count += 1
    buckets.set(key, current)
    await next()
  })
}
