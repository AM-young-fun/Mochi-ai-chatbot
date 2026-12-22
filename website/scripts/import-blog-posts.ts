/**
 * Idempotent import of website/content/blog/*.md into Postgres.
 *
 *   cd website
 *   BLOG_DATABASE_URL='postgresql://…' npm run blog:import
 *
 * Creates the blog_posts table if needed, then upserts every published Markdown post.
 * Re-running updates rows from the files in the repo (same slug, frontmatter, dates, body).
 */
import fs from "node:fs";
import path from "node:path";
import { parsePost, serializePost } from "../lib/blog-md";
import { BLOG_SCHEMA_SQL, blogDatabaseUrl, closeBlogPool, ensureBlogSchema, getBlogPool } from "../lib/blog-db";

function blogDir(): string {
  const a = path.join(process.cwd(), "content", "blog");
  return fs.existsSync(a) ? a : path.join(process.cwd(), "website", "content", "blog");
}

function dateOrNull(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function migrationSql(): string {
  const candidates = [
    path.join(process.cwd(), "db", "migrations", "001_blog_posts.sql"),
    path.join(process.cwd(), "website", "db", "migrations", "001_blog_posts.sql"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
  }
  return BLOG_SCHEMA_SQL;
}

async function main() {
  const url = blogDatabaseUrl();
  if (!url) {
    console.error("Set BLOG_DATABASE_URL (or DATABASE_URL) to the Postgres Session Pooler connection string.");
    process.exit(1);
  }

  const pool = getBlogPool(url);
  await pool.query(migrationSql());
  await ensureBlogSchema(pool);

  const dir = blogDir();
  if (!fs.existsSync(dir)) {
    console.error(`No blog directory at ${dir}`);
    process.exit(1);
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  let upserted = 0;
  for (const file of files) {
    const slug = file.slice(0, -3);
    const raw = fs.readFileSync(path.join(dir, file), "utf8");
    const post = parsePost(slug, raw);
    const markdown = serializePost(post);
    await pool.query(
      `INSERT INTO blog_posts (slug, status, markdown, title, description, published, updated, keywords)
       VALUES ($1, 'published', $2, $3, $4, $5::date, $6::date, $7)
       ON CONFLICT (slug, status) DO UPDATE SET
         markdown = EXCLUDED.markdown,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         published = EXCLUDED.published,
         updated = EXCLUDED.updated,
         keywords = EXCLUDED.keywords`,
      [slug, markdown, post.title, post.description, dateOrNull(post.published), dateOrNull(post.updated), post.keywords],
    );
    upserted++;
    console.log(`upserted ${slug}`);
  }

  const count = await pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM blog_posts WHERE status = 'published'`);
  console.log(`Done. Upserted ${upserted} Markdown file(s); ${count.rows[0]?.n ?? "?"} published row(s) in blog_posts.`);
  await closeBlogPool();
}

main().catch(async (err) => {
  console.error(err);
  await closeBlogPool();
  process.exit(1);
});
