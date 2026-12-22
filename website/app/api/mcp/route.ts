import { mcpNoStream, mcpPost } from "@/lib/blog-mcp-http";
import { revalidateBlog } from "@/lib/blog-revalidate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const res = await mcpPost(req);
  if (res.ok) revalidateBlog();
  return res;
}
export const GET = mcpNoStream;
export const DELETE = mcpNoStream;
