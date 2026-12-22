import { mcpNoStream, mcpPost } from "@/lib/blog-mcp-http";
import { revalidateBlog } from "@/lib/blog-revalidate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// For clients that only take a URL (claude.ai custom connectors, Grok's app): the key is in the path.
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const res = await mcpPost(req, (await params).key);
  if (res.ok) revalidateBlog();
  return res;
}
export const GET = mcpNoStream;
export const DELETE = mcpNoStream;
