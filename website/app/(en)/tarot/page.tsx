import { TarotPage } from "@/components/Tarot";
import { TAROT } from "@/lib/tarot";
import { tarotMetadata } from "@/lib/site";

export const metadata = tarotMetadata(TAROT.title, TAROT.description);

export default function TarotRoute() {
  return <TarotPage />;
}
