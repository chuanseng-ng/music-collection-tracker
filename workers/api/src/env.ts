export type Env = {
  DB: D1Database
  COVERS: R2Bucket
  /** Full origin of the Zero Trust team, e.g. https://example.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN: string
  /** Application Audience (AUD) tag of the Access application. */
  ACCESS_AUD: string
}
