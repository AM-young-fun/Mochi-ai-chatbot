import { getPosts } from "@/lib/blog";
import { OG_SIZE, postCard } from "@/lib/og-post";

export const revalidate = 60;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Mochi blog post";
export async function generateStaticParams() {
  return (await getPosts()).map((p) => ({ slug: p.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  return postCard((await params).slug);
}
