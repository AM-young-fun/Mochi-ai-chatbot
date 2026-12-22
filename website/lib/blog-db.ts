// Postgres connection for the website blog. Uses BLOG_DATABASE_URL, or DATABASE_URL if that is empty.
// No "@/" imports: the import script and repo-root tests load this file directly.
import pg from "pg";

export const BLOG_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS blog_posts (
  slug TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('published', 'draft')),
  markdown TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  published DATE,
  updated DATE,
  keywords TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (slug, status)
);

CREATE INDEX IF NOT EXISTS blog_posts_status_published_idx
  ON blog_posts (status, published DESC, slug);

CREATE INDEX IF NOT EXISTS blog_posts_published_live_idx
  ON blog_posts (published DESC, slug)
  WHERE status = 'published';

CREATE OR REPLACE FUNCTION blog_posts_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS blog_posts_set_updated_at ON blog_posts;
CREATE TRIGGER blog_posts_set_updated_at
  BEFORE UPDATE ON blog_posts
  FOR EACH ROW
  EXECUTE PROCEDURE blog_posts_touch_updated_at();
`;

/** Connection string for the blog database, or "" when neither env var is set. */
export function blogDatabaseUrl(): string {
  return (process.env.BLOG_DATABASE_URL || process.env.DATABASE_URL || "").trim();
}

function hostnameOf(url: string): string {
  try {
    return new URL(url.replace(/^postgres(ql)?:/i, "http:")).hostname;
  } catch {
    return "";
  }
}

/** Supabase (and most hosted Postgres) require TLS. Local servers usually do not. */
export function blogPgSsl(url: string): pg.ConnectionConfig["ssl"] {
  const host = hostnameOf(url);
  if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1") return undefined;
  try {
    const mode = new URL(url.replace(/^postgres(ql)?:/i, "http:")).searchParams.get("sslmode");
    if (mode === "disable") return undefined;
  } catch {
    /* use TLS */
  }
  // Session pooler certificates are issued for the pooler host; Node on Vercel still needs TLS on.
  return { rejectUnauthorized: false };
}

type GlobalPool = typeof globalThis & { __mochiBlogPool?: pg.Pool; __mochiBlogPoolUrl?: string };

export function getBlogPool(url = blogDatabaseUrl()): pg.Pool {
  if (!url) throw new Error("BLOG_DATABASE_URL (or DATABASE_URL) isn't set.");
  const g = globalThis as GlobalPool;
  if (g.__mochiBlogPool && g.__mochiBlogPoolUrl === url) return g.__mochiBlogPool;
  if (g.__mochiBlogPool) void g.__mochiBlogPool.end().catch(() => undefined);
  const pool = new pg.Pool({
    connectionString: url,
    ssl: blogPgSsl(url),
    // Vercel serverless: one connection per isolate is enough and stays under pooler limits.
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });
  pool.on("error", (err) => console.error(`[blog] database connection error: ${err.message}`));
  g.__mochiBlogPool = pool;
  g.__mochiBlogPoolUrl = url;
  return pool;
}

export async function closeBlogPool(): Promise<void> {
  const g = globalThis as GlobalPool;
  const pool = g.__mochiBlogPool;
  g.__mochiBlogPool = undefined;
  g.__mochiBlogPoolUrl = undefined;
  if (pool) await pool.end().catch(() => undefined);
}

let schemaReady: Promise<void> | null = null;

/** Creates the blog table if needed. Safe to call on every write. */
export async function ensureBlogSchema(pool = getBlogPool()): Promise<void> {
  if (!schemaReady) {
    schemaReady = pool.query(BLOG_SCHEMA_SQL).then(() => undefined).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
}
