export const apiContract = {
  version: "v1",
  envelope: {
    success: { success: true, data: {}, meta: {} },
    error: { success: false, error: { code: "VALIDATION_ERROR", message: "...", details: {} } },
  },
  pagination: {
    page: "number >= 1",
    limit: "number 1..100",
    total: "number",
  },
  endpoints: {
    auth: ["POST /v1/auth/login", "POST /v1/auth/refresh", "POST /v1/auth/logout"],
    articles: [
      "GET /v1/articles",
      "GET /v1/articles/:slug",
      "POST /v1/articles",
      "PATCH /v1/articles/:id",
      "POST /v1/articles/:id/submit-review",
      "POST /v1/articles/:id/publish",
      "POST /v1/articles/:id/unpublish",
      "POST /v1/articles/:id/schedule",
      "POST /v1/articles/:id/restore",
      "DELETE /v1/articles/:id",
    ],
    transfers: [
      "GET /v1/transfers",
      "GET /v1/transfers/:id",
      "POST /v1/transfers",
      "PATCH /v1/transfers/:id",
      "DELETE /v1/transfers/:id",
    ],
    football: [
      "GET /v1/football/usage",
      "GET /v1/football/fixtures",
      "GET /v1/football/livescore",
      "GET /v1/football/standings",
      "GET /v1/football/topscorers",
    ],
  },
} as const
