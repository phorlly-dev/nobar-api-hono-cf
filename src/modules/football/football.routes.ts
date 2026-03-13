import { Hono } from "hono"
import { z } from "zod"
import { zValidator } from "@hono/zod-validator"
import type { Bindings } from "@/types/env"
import { fetchApiFootballWithCache, getUsage } from "./apiFootball"
import { mapFixtures, mapStandings, mapTopScorers } from "./football.mapper"

const football = new Hono<{ Bindings: Bindings }>()

const fixturesQuerySchema = z.object({
  normalized: z.coerce.boolean().optional(),
  league: z.coerce.number().int().positive().optional(),
  season: z.coerce.number().int().optional(),
  date: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  team: z.coerce.number().int().positive().optional(),
  id: z.coerce.number().int().positive().optional(),
  h2h: z.string().optional(),
  next: z.coerce.number().int().positive().max(20).optional(),
  last: z.coerce.number().int().positive().max(20).optional(),
  live: z.string().optional(),
  timezone: z.string().optional(),
})

const livescoreQuerySchema = z.object({
  normalized: z.coerce.boolean().optional(),
  league: z.coerce.number().int().positive().optional(),
  timezone: z.string().optional(),
})

const standingsQuerySchema = z.object({
  normalized: z.coerce.boolean().optional(),
  league: z.coerce.number().int().positive(),
  season: z.coerce.number().int(),
})

const scoresFixturesQuerySchema = z.object({
  normalized: z.coerce.boolean().optional(),
  date: z.string().optional(),
  timezone: z.string().optional(),
  league: z.coerce.number().int().positive().optional(),
  season: z.coerce.number().int().optional(),
  team: z.coerce.number().int().positive().optional(),
  liveOnly: z.coerce.boolean().optional(),
  search: z.string().optional(),
})

const fixtureIdQuerySchema = z.object({
  fixture: z.coerce.number().int().positive(),
})

const injuriesQuerySchema = z.object({
  team: z.coerce.number().int().positive(),
  season: z.coerce.number().int(),
  league: z.coerce.number().int().positive().optional(),
})

const squadQuerySchema = z.object({
  team: z.coerce.number().int().positive(),
})

football.get("/usage", (c) => {
  const usage = getUsage()
  return c.json({
    success: true,
    data: {
      ...usage,
      dailyLimit: c.env.API_FOOTBALL_DAILY_LIMIT ?? 7000,
    },
  })
})

football.get("/fixtures", zValidator("query", fixturesQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const { normalized, ...apiQuery } = q

  const endpoint = q.h2h ? "/fixtures/headtohead" : "/fixtures"

  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint,
    query: apiQuery,
    ttlMs: q.live ? 30_000 : 5 * 60_000,
  })

  const normalizedData = mapFixtures((result.data ?? {}) as { response?: any[] })

  return c.json({
    success: true,
    data: normalized ? normalizedData : result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false, normalized: !!normalized },
  })
})

football.get("/livescore", zValidator("query", livescoreQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const { normalized, ...rest } = q

  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/fixtures",
    query: { ...rest, live: rest.league ? String(rest.league) : "all" },
    ttlMs: 30_000,
  })

  const normalizedData = mapFixtures((result.data ?? {}) as { response?: any[] })

  return c.json({
    success: true,
    data: normalized === false ? result.data : normalizedData,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false, normalized: normalized !== false },
  })
})

football.get("/scores-fixtures", zValidator("query", scoresFixturesQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const {
    normalized,
    search,
    liveOnly,
    ...baseQuery
  } = q

  const query = {
    ...baseQuery,
    ...(liveOnly ? { live: q.league ? String(q.league) : "all" } : {}),
    ...(!liveOnly && !q.date ? { date: new Date().toISOString().slice(0, 10) } : {}),
  }

  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/fixtures",
    query,
    ttlMs: liveOnly ? 30_000 : 5 * 60_000,
  })

  let rows = mapFixtures((result.data ?? {}) as { response?: any[] })

  if (search?.trim()) {
    const keyword = search.trim().toLowerCase()
    rows = rows.filter((m: any) =>
      String(m?.teams?.home?.name ?? "").toLowerCase().includes(keyword) ||
      String(m?.teams?.away?.name ?? "").toLowerCase().includes(keyword) ||
      String(m?.league?.name ?? "").toLowerCase().includes(keyword)
    )
  }

  const grouped = rows.reduce((acc: Record<string, { league: any; matches: any[] }>, item: any) => {
    const key = `${item?.league?.id ?? "unknown"}`
    if (!acc[key]) {
      acc[key] = { league: item.league, matches: [] }
    }
    acc[key].matches.push(item)
    return acc
  }, {})

  return c.json({
    success: true,
    data: normalized === false ? result.data : { groups: Object.values(grouped), totalMatches: rows.length },
    meta: {
      cached: result.cached,
      stale: "stale" in result ? result.stale : false,
      normalized: normalized !== false,
      pollingHintSeconds: liveOnly ? 30 : 60,
    },
  })
})

football.get("/standings", zValidator("query", standingsQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const { normalized, ...apiQuery } = q

  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/standings",
    query: apiQuery,
    ttlMs: 6 * 60 * 60_000,
  })

  const normalizedData = mapStandings((result.data ?? {}) as { response?: any[] })

  return c.json({
    success: true,
    data: normalized ? normalizedData : result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false, normalized: !!normalized },
  })
})

football.get("/topscorers", zValidator("query", standingsQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const { normalized, ...apiQuery } = q

  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/players/topscorers",
    query: apiQuery,
    ttlMs: 6 * 60 * 60_000,
  })

  const normalizedData = mapTopScorers((result.data ?? {}) as { response?: any[] })

  return c.json({
    success: true,
    data: normalized ? normalizedData : result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false, normalized: !!normalized },
  })
})

football.get("/topassists", zValidator("query", standingsQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const { normalized, ...apiQuery } = q

  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/players/topassists",
    query: apiQuery,
    ttlMs: 6 * 60 * 60_000,
  })

  const normalizedData = mapTopScorers((result.data ?? {}) as { response?: any[] })

  return c.json({
    success: true,
    data: normalized ? normalizedData : result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false, normalized: !!normalized },
  })
})

football.get("/fixture-events", zValidator("query", fixtureIdQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/fixtures/events",
    query: { fixture: q.fixture },
    ttlMs: 30_000,
  })

  return c.json({
    success: true,
    data: result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false },
  })
})

football.get("/fixture-lineups", zValidator("query", fixtureIdQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/fixtures/lineups",
    query: { fixture: q.fixture },
    ttlMs: 5 * 60_000,
  })

  return c.json({
    success: true,
    data: result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false },
  })
})

football.get("/fixture-statistics", zValidator("query", fixtureIdQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/fixtures/statistics",
    query: { fixture: q.fixture },
    ttlMs: 30_000,
  })

  return c.json({
    success: true,
    data: result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false },
  })
})

football.get("/fixture-players", zValidator("query", fixtureIdQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/fixtures/players",
    query: { fixture: q.fixture },
    ttlMs: 5 * 60_000,
  })

  return c.json({
    success: true,
    data: result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false },
  })
})

football.get("/injuries", zValidator("query", injuriesQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/injuries",
    query: q,
    ttlMs: 60 * 60_000,
  })

  return c.json({
    success: true,
    data: result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false },
  })
})

football.get("/squads", zValidator("query", squadQuerySchema), async (c) => {
  const q = c.req.valid("query")
  const result = await fetchApiFootballWithCache({
    bindings: c.env,
    endpoint: "/players/squads",
    query: q,
    ttlMs: 6 * 60 * 60_000,
  })

  return c.json({
    success: true,
    data: result.data,
    meta: { cached: result.cached, stale: "stale" in result ? result.stale : false },
  })
})

export default football
