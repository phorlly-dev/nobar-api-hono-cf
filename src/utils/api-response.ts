export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INTERNAL_ERROR"

export type ApiError = {
  code: ApiErrorCode | string
  message: string
  details?: unknown
}

export type ApiSuccess<T = unknown, M = unknown> = {
  success: true
  data: T
  meta?: M
}

export type ApiFailure = {
  success: false
  error: ApiError
}

export const ok = <T, M = undefined>(data: T, meta?: M): ApiSuccess<T, M> =>
  meta === undefined ? { success: true, data } : { success: true, data, meta }

export const fail = (code: ApiErrorCode | string, message: string, details?: unknown): ApiFailure => ({
  success: false,
  error: { code, message, ...(details === undefined ? {} : { details }) },
})
