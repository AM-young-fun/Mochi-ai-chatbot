import { TarotRevealPage } from "@/components/TarotReveal";
import { REVEAL } from "@/lib/tarot-reveal";
import { tarotRevealMetadata } from "@/lib/site";

export const metadata = tarotRevealMetadata(REVEAL.title, REVEAL.description);

export default function TarotRevealRoute() {
  return <TarotRevealPage />;
}
