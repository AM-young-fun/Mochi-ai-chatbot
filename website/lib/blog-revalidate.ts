import { revalidatePath } from "next/cache";

/** Drop cached blog pages after a draft is published or a live post is edited. */
export function revalidateBlog(slug?: string) {
  revalidatePath("/blog");
  revalidatePath("/sitemap.xml");
  if (slug) {
    revalidatePath(`/blog/${slug}`);
    revalidatePath(`/blog/${slug}/opengraph-image`);
    revalidatePath(`/blog/${slug}/twitter-image`);
  } else {
    revalidatePath("/blog/[slug]", "page");
  }
}
