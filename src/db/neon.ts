import { Pool } from "@neondatabase/serverless"

export const getPool = (connectionString: string) =>
  new Pool({ connectionString })
