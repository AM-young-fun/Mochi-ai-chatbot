// Where the blog MCP keeps posts: Postgres (BLOG_DATABASE_URL, or DATABASE_URL).
// Published posts and drafts share one table, keyed by (slug, status).
// No "@/" imports: the repo-root tests import this file.

import { parsePost } from "./blog-md";
import { blogDatabaseUrl, ensureBlogSchema, getBlogPool } from "./blog-db";

export type Where = "published" | "drafts";

export interface StoredFile {
  slug: string;
  text: string;
  /** Opaque version token, needed to update or delete the row. */
  sha: string;
}

export interface BlogStore {
  list(where: Where): Promise<StoredFile[]>;
  get(where: Where, slug: string): Promise<StoredFile | null>;
  put(where: Where, slug: string, text: string, message: string, sha?: string): Promise<void>;
  remove(where: Where, slug: string, sha: string, message: string): Promise<void>;
}

const STATUS: Record<Where, "published" | "draft"> = { published: "published", drafts: "draft" };

function statusOf(where: Where) {
  return STATUS[where];
}

function dateOrNull(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function metaFromMarkdown(slug: string, text: string) {
  try {
    const p = parsePost(slug, text);
    return {
      title: p.title,
      description: p.description,
      published: dateOrNull(p.published),
      updated: dateOrNull(p.updated),
      keywords: p.keywords,
    };
  } catch {
    return { title: "", description: "", published: null, updated: null, keywords: [] as string[] };
  }
}

interface BlogRow {
  slug: string;
  markdown: string;
  sha: string;
}

/** Postgres-backed store. Creates the table on first use. */
export class PostgresStore implements BlogStore {
  constructor(private readonly url = blogDatabaseUrl()) {}

  private pool() {
    if (!this.url) throw new Error("BLOG_DATABASE_URL (or DATABASE_URL) isn't set.");
    return getBlogPool(this.url);
  }

  private async ready() {
    const pool = this.pool();
    await ensureBlogSchema(pool);
    return pool;
  }

  async list(where: Where): Promise<StoredFile[]> {
    const pool = await this.ready();
    const r = await pool.query<BlogRow>(
      `SELECT slug, markdown, updated_at::text AS sha FROM blog_posts WHERE status = $1 ORDER BY slug`,
      [statusOf(where)],
    );
    return r.rows.map((row) => ({ slug: row.slug, text: row.markdown, sha: row.sha }));
  }

  async get(where: Where, slug: string): Promise<StoredFile | null> {
    const pool = await this.ready();
    const r = await pool.query<BlogRow>(
      `SELECT slug, markdown, updated_at::text AS sha FROM blog_posts WHERE status = $1 AND slug = $2`,
      [statusOf(where), slug],
    );
    const row = r.rows[0];
    return row ? { slug: row.slug, text: row.markdown, sha: row.sha } : null;
  }

  async put(where: Where, slug: string, text: string, _message: string, sha?: string): Promise<void> {
    const pool = await this.ready();
    const meta = metaFromMarkdown(slug, text);
    const status = statusOf(where);
    if (sha) {
      const r = await pool.query(
        `UPDATE blog_posts
            SET markdown = $1, title = $2, description = $3, published = $4::date, updated = $5::date, keywords = $6
          WHERE slug = $7 AND status = $8 AND updated_at::text = $9`,
        [text, meta.title, meta.description, meta.published, meta.updated, meta.keywords, slug, status, sha],
      );
      if (r.rowCount) return;
      const cur = await this.get(where, slug);
      if (!cur) throw new Error("Postgres UPDATE: 404 file not found");
      throw new Error("Postgres UPDATE: 409 sha does not match");
    }
    try {
      await pool.query(
        `INSERT INTO blog_posts (slug, status, markdown, title, description, published, updated, keywords)
         VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8)`,
        [slug, status, text, meta.title, meta.description, meta.published, meta.updated, meta.keywords],
      );
    } catch (err) {
      if ((err as { code?: string }).code === "23505") throw new Error("Postgres INSERT: 409 sha does not match");
      throw err;
    }
  }

  async remove(where: Where, slug: string, sha: string, _message: string): Promise<void> {
    const pool = await this.ready();
    const r = await pool.query(
      `DELETE FROM blog_posts WHERE slug = $1 AND status = $2 AND updated_at::text = $3`,
      [slug, statusOf(where), sha],
    );
    if (r.rowCount) return;
    const cur = await this.get(where, slug);
    if (!cur) throw new Error("Postgres DELETE: 404 file not found");
    throw new Error("Postgres DELETE: 409 sha does not match");
  }
}

/** For tests and local trials: the same behaviour, kept in memory. */
export class MemoryStore implements BlogStore {
  readonly files: Record<Where, Map<string, StoredFile>> = { published: new Map(), drafts: new Map() };
  readonly commits: { where: Where; message: string }[] = [];
  private n = 0;
  async list(where: Where) { return [...this.files[where].values()]; }
  async get(where: Where, slug: string) { return this.files[where].get(slug) ?? null; }
  async put(where: Where, slug: string, text: string, message: string, sha?: string) {
    const cur = this.files[where].get(slug);
    if (cur && cur.sha !== sha) throw new Error("GitHub PUT: 409 sha does not match");
    if (!cur && sha) throw new Error("GitHub PUT: 404 file not found");
    this.files[where].set(slug, { slug, text, sha: `sha${++this.n}` });
    this.commits.push({ where, message });
  }
  async remove(where: Where, slug: string, sha: string, message: string) {
    if (this.files[where].get(slug)?.sha !== sha) throw new Error("GitHub DELETE: 409 sha does not match");
    this.files[where].delete(slug);
    this.commits.push({ where, message });
  }
}
