import { z } from "zod"

export const articleStatusEnum = z.enum(["draft", "review", "published", "archived"])
export const articleTypeEnum = z.enum(["news", "match_preview", "match_report", "analysis"])

export const createArticleSchema = z.object({
  title: z.string().min(5).max(180),
  slug: z.string().min(3).max(220).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid slug format"),
  excerpt: z.string().max(500).optional(),
  content: z.string().min(20),
  coverImageUrl: z.string().url().optional(),
  sourceName: z.string().optional(),
  sourceUrl: z.string().url().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  status: articleStatusEnum.default("draft"),
  articleType: articleTypeEnum.optional(),
  leagueId: z.number().int().positive().nullable().optional(),
  fixtureId: z.number().int().positive().nullable().optional(),
  teamId: z.number().int().positive().nullable().optional(),
})

export const updateArticleSchema = createArticleSchema.partial()

export const listArticlesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: articleStatusEnum.optional(),
  category: z.string().optional(),
  articleType: articleTypeEnum.optional(),
  leagueId: z.coerce.number().int().positive().optional(),
  fixtureId: z.coerce.number().int().positive().optional(),
  teamId: z.coerce.number().int().positive().optional(),
  q: z.string().optional(),
  sort: z.enum(["latest", "oldest", "popular"]).default("latest"),
})
