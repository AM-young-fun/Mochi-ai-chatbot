-- Mochi blog posts and drafts. Run once against the website database
-- (Supabase Session Pooler connection string in BLOG_DATABASE_URL).
-- Safe to re-run: every statement is IF NOT EXISTS / CREATE OR REPLACE.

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
