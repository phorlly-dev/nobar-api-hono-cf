import type { Bindings } from "@/types/env"

type CacheEntry = {
  expiresAt: number
  value: unknown
}

type FetchResult = {
  data: unknown
  cached: boolean
  stale?: boolean
}

const memoryCache = new Map<string, CacheEntry>()

const usageState: { day: string; count: number } = {
  day: new Date().toISOString().slice(0, 10),
  count: 0,
}

function resetDailyCounterIfNeeded() {
  const today = new Date().toISOString().slice(0, 10)
  if (usageState.day !== today) {
    usageState.day = today
    usageState.count = 0
  }
}

function getCacheKey(endpoint: string, query?: Record<string, string | number | undefined>) {
  const base = "https://cache.nobar.internal"
  const url = new URL(endpoint, base)

  if (query) {
    const entries = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== "")
      .sort(([a], [b]) => a.localeCompare(b))

    for (const [k, v] of entries) {
      url.searchParams.set(k, String(v))
    }
  }

  return url.toString()
}

function getMemoryCache(cacheKey: string) {
  const hit = memoryCache.get(cacheKey)
  if (!hit) return null
  if (hit.expiresAt <= Date.now()) return null
  return hit.value
}

function setMemoryCache(cacheKey: string, value: unknown, ttlMs: number) {
  memoryCache.set(cacheKey, { value, expiresAt: Date.now() + ttlMs })
}

async function getEdgeCache(cacheKey: string) {
  const cache = caches.default
  const req = new Request(cacheKey, { method: "GET" })
  const hit = await cache.match(req)
  if (!hit) return null

  try {
    return (await hit.json()) as unknown
  } catch {
    return null
  }
}

async function setEdgeCache(cacheKey: string, value: unknown, ttlMs: number) {
  const cache = caches.default
  const req = new Request(cacheKey, { method: "GET" })

  const res = new Response(JSON.stringify(value), {
    headers: {
      "content-type": "application/json",
      "cache-control": `public, max-age=${Math.max(1, Math.floor(ttlMs / 1000))}`,
    },
  })

  await cache.put(req, res)
}

export function getUsage() {
  resetDailyCounterIfNeeded()
  return { day: usageState.day, count: usageState.count }
}

export async function fetchApiFootballWithCache(opts: {
  bindings: Bindings
  endpoint: string
  query?: Record<string, string | number | undefined>
  ttlMs: number
}): Promise<FetchResult> {
  const { bindings, endpoint, query, ttlMs } = opts

  if (!bindings.API_FOOTBALL_KEY) {
    throw new Error("Missing API_FOOTBALL_KEY binding")
  }

  const apiBase = bindings.API_FOOTBALL_BASE_URL ?? "https://v3.football.api-sports.io"
  const upstreamUrl = new URL(endpoint, apiBase)

  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== "") upstreamUrl.searchParams.set(k, String(v))
    }
  }

  const cacheKey = getCacheKey(endpoint, query)

  const memoryHit = getMemoryCache(cacheKey)
  if (memoryHit) {
    return { data: memoryHit, cached: true }
  }

  const edgeHit = await getEdgeCache(cacheKey)
  if (edgeHit) {
    setMemoryCache(cacheKey, edgeHit, ttlMs)
    return { data: edgeHit, cached: true }
  }

  resetDailyCounterIfNeeded()
  const dailyLimit = bindings.API_FOOTBALL_DAILY_LIMIT ?? 7000
  if (usageState.count >= dailyLimit) {
    // Try stale memory fallback if available (expired but present)
    const stale = memoryCache.get(cacheKey)
    if (stale?.value) {
      return { data: stale.value, cached: true, stale: true }
    }
    throw new Error(`Daily quota exceeded (${dailyLimit})`)
  }

  const res = await fetch(upstreamUrl.toString(), {
    headers: {
      "x-apisports-key": bindings.API_FOOTBALL_KEY,
    },
  })

  if (!res.ok) {
    const stale = memoryCache.get(cacheKey)
    if (stale?.value) {
      return { data: stale.value, cached: true, stale: true }
    }
    throw new Error(`API-Football error: ${res.status}`)
  }

  const json = (await res.json()) as { errors?: unknown; response?: unknown }
  usageState.count += 1

  setMemoryCache(cacheKey, json, ttlMs)
  await setEdgeCache(cacheKey, json, ttlMs)

  return { data: json, cached: false }
}
