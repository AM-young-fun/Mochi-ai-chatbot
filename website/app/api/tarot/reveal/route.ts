import { revealPost } from "@/lib/tarot-reveal-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = (req: Request) => revealPost(req);
