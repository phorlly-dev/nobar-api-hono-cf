import { z } from "zod"

export const transferTypeEnum = z.enum([
  "Permanent",
  "Loan",
  "Free",
  "Contract Extension",
])

export const transferStatusEnum = z.enum(["Official", "Rumor", "Negotiating"])

export const listTransfersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: transferStatusEnum.optional(),
  type: transferTypeEnum.optional(),
  club: z.string().optional(),
  q: z.string().optional(),
  sort: z.enum(["latest", "oldest", "trend"]).default("latest"),
})

export const createTransferSchema = z.object({
  // NOTE: IDs are UUIDs from players/clubs tables
  playerId: z.string().uuid(),
  fromClubId: z.string().uuid().nullable().optional(),
  toClubId: z.string().uuid().nullable().optional(),
  transferType: transferTypeEnum,
  status: transferStatusEnum.default("Rumor"),
  feeEur: z.number().nonnegative().nullable().optional(),
  feeText: z.string().nullable().optional(),
  marketValueEur: z.number().nonnegative().nullable().optional(),
  trendPercent: z.number().min(-100).max(100).default(0),
  window: z.string().nullable().optional(),
  transferDate: z.string().date().nullable().optional(),
  sourceUrl: z.string().url().max(500).nullable().optional(),
  notes: z.string().nullable().optional(),
})

export const updateTransferSchema = createTransferSchema.partial()
