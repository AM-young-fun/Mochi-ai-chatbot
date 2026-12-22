/**
 * Blog posts (English). Published posts live in Postgres (`blog_posts`) when BLOG_DATABASE_URL
 * (or DATABASE_URL) is set. The blog index, the post pages, the sitemap and the BlogPosting
 * structured data all read from here.
 *
 * Posts are written and published through the blog MCP (/api/mcp). Drafts stay in the same
 * table with status `draft` and never appear on the public site. If the database URL is missing
 * (local builds, CI without secrets), the Markdown files in website/content/blog are used so
 * static generation still succeeds.
 * Keep the Flatkey disclosure and the privacy caveat in every post that pitches Mochi.
 */
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { parsePost, readMinutes, renderMarkdown, type PostFile } from "./blog-md";
import { blogDatabaseUrl } from "./blog-db";
import { PostgresStore } from "./blog-store";

export interface BlogPost extends PostFile {
  minutes: number;
  /** The body rendered to safe HTML. */
  html: string;
}

export const BLOG_PATH = "/blog";
export const postPath = (slug: string) => `${BLOG_PATH}/${slug}`;

/** website/content/blog, wherever the build runs from (website/ or the repo root). */
export function blogDir(): string {
  const a = path.join(process.cwd(), "content", "blog");
  return fs.existsSync(a) ? a : path.join(process.cwd(), "website", "content", "blog");
}

export function toBlogPost(p: PostFile): BlogPost {
  return { ...p, minutes: readMinutes(p.body), html: renderMarkdown(p.body, p.slug) };
}

function visible(posts: BlogPost[]): BlogPost[] {
  const today = new Date().toISOString().slice(0, 10);
  return posts
    // A post dated in the future waits until that day.
    .filter((p) => p.title && p.published && p.published <= today)
    .sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : a.slug.localeCompare(b.slug)));
}

function loadPostsFromDisk(): BlogPost[] {
  const dir = blogDir();
  if (!fs.existsSync(dir)) return [];
  return visible(
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => {
        try {
          return toBlogPost(parsePost(f.slice(0, -3), fs.readFileSync(path.join(dir, f), "utf8")));
        } catch {
          return null;
        }
      })
      .filter((p): p is BlogPost => !!p),
  );
}

async function loadPostsFromDb(): Promise<BlogPost[]> {
  const files = await new PostgresStore().list("published");
  return visible(
    files
      .map((f) => {
        try {
          return toBlogPost(parsePost(f.slug, f.text));
        } catch {
          return null;
        }
      })
      .filter((p): p is BlogPost => !!p),
  );
}

async function loadPostsUncached(): Promise<BlogPost[]> {
  if (!blogDatabaseUrl()) return loadPostsFromDisk();
  try {
    return await loadPostsFromDb();
  } catch (err) {
    console.warn(`[blog] Postgres read failed, using Markdown files: ${(err as Error).message}`);
    return loadPostsFromDisk();
  }
}

/** Newest first. Cached per request. */
export const getPosts = cache(loadPostsUncached);

export async function getPostBySlug(slug: string): Promise<BlogPost | undefined> {
  return (await getPosts()).find((p) => p.slug === slug);
}
