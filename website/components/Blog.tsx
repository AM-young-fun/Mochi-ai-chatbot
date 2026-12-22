import { BLOG_PATH, getPosts, postPath, type BlogPost } from "@/lib/blog";
import { RAILWAY_DEPLOY, SITE_URL, deployPathFor, flatkeyKeyUrl } from "@/lib/site";

const fmt = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
const ext = { target: "_blank", rel: "noopener" } as const;

function Header() {
  return (
    <header className="blog-head">
      <div className="wrap narrow blog-bar">
        <a href="/" className="blog-brand"><img src="/mochi-avatar-512.png" alt="" width={32} height={32} /> Mochi</a>
        <nav>
          <a href={BLOG_PATH}>Blog</a>
          <a href="/#get-started">Setup guide</a>
        </nav>
      </div>
    </header>
  );
}

export async function BlogIndex() {
  const posts = await getPosts();
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "Blog",
      name: "Mochi blog",
      url: SITE_URL + BLOG_PATH,
      inLanguage: "en",
      publisher: { "@type": "Organization", name: "Mochi", url: SITE_URL, logo: { "@type": "ImageObject", url: `${SITE_URL}/mochi-avatar-512.png` } },
      blogPost: posts.map((p) => ({
        "@type": "BlogPosting",
        headline: p.title,
        description: p.description,
        url: SITE_URL + postPath(p.slug),
        datePublished: p.published,
        dateModified: p.updated,
        image: `${SITE_URL}/og/blog.png`,
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Mochi", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Blog", item: SITE_URL + BLOG_PATH },
      ],
    },
  ];
  return (
    <>
      <Header />
      <main className="blog wrap narrow">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
        <h1>Mochi blog</h1>
        <p className="muted">Notes on running your own AI companion: memory, costs, hosting and the catches.</p>
        <ul className="blog-list">
          {posts.map((p) => (
            <li key={p.slug}>
              <a href={postPath(p.slug)}>
                <h2>{p.title}</h2>
                <p>{p.description}</p>
                <span className="muted">{fmt(p.published)} · {p.minutes} min read</span>
              </a>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}

export function BlogArticle({ post }: { post: BlogPost }) {
  const url = SITE_URL + postPath(post.slug);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description: post.description,
      datePublished: post.published,
      dateModified: post.updated,
      inLanguage: "en",
      mainEntityOfPage: url,
      url,
      image: { "@type": "ImageObject", url: `${SITE_URL}/og/blog.png`, width: 1200, height: 630 },
      keywords: post.keywords.join(", "),
      author: { "@type": "Organization", name: "Mochi", url: SITE_URL },
      publisher: { "@type": "Organization", name: "Mochi", url: SITE_URL, logo: { "@type": "ImageObject", url: `${SITE_URL}/mochi-avatar-512.png` } },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Mochi", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Blog", item: SITE_URL + BLOG_PATH },
        { "@type": "ListItem", position: 3, name: post.title, item: url },
      ],
    },
  ];
  return (
    <>
      <Header />
      <main className="blog wrap narrow">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <p className="crumbs"><a href={BLOG_PATH}>← All posts</a></p>
        <article>
          <h1>{post.title}</h1>
          <p className="muted">{fmt(post.published)} · {post.minutes} min read</p>
          <div className="post-body" dangerouslySetInnerHTML={{ __html: post.html }} />
        </article>
        <aside className="blog-cta">
          <img src="/mochi-avatar-512.png" alt="" width={72} height={72} />
          <div>
            <b>Try Mochi</b>
            <p>Free and open source. Get a Flatkey key ($1 free credit for new accounts), then follow the setup guide.</p>
            <div className="ctas">
              <a className="btn btn-sm btn-pink" href={flatkeyKeyUrl("blog_key", "en")} {...ext} data-cta="blog_key">🔑 Get a Flatkey key</a>
              <a className="btn btn-sm btn-ghost" href="/#get-started" data-cta="blog_guide">🚀 Setup guide</a>
              <a className="btn btn-sm btn-railway" href={RAILWAY_DEPLOY} {...ext} data-cta="blog_railway">🚂 Deploy on Railway</a>
              <a className="btn btn-sm btn-ghost" href={deployPathFor("en")} data-cta="blog_deploy_more">Other ways to deploy →</a>
            </div>
          </div>
        </aside>
      </main>
    </>
  );
}
