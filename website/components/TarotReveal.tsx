import Image from "next/image";
import { GitHubIcon } from "./GitHubIcon";
import { RevealForm } from "./TarotRevealForm";
import { CHARACTER_AI_FOOTER, CHARACTER_AI_PATH } from "@/lib/character-ai";
import { TAROT_ANNOUNCE, TAROT_PATH } from "@/lib/tarot";
import { REVEAL } from "@/lib/tarot-reveal";
import { PRIVACY } from "@/lib/privacy";
import { TERMS } from "@/lib/terms";
import { REPO, privacyPathFor, tarotRevealUrl, tarotUrl, termsPathFor, urlFor } from "@/lib/site";

const R = REVEAL;
const ext = { target: "_blank", rel: "noopener" } as const;

/** /tarot/reveal: photo of the drawn cards in, a reading out. Opened from the QR code on the printed deck. */
export function TarotRevealPage() {
  const crumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Mochi", item: urlFor("en") },
      { "@type": "ListItem", position: 2, name: "Tarot readings", item: tarotUrl() },
      { "@type": "ListItem", position: 3, name: "Read your cards", item: tarotRevealUrl() },
    ],
  };

  return (
    <div className="cai tarot reveal">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbLd).replace(/</g, "\\u003c") }} />
      <a className="skip" href="#main">Skip to content</a>
      <header className="nav">
        <div className="wrap nav-in">
          <a className="brand" href="/">
            <Image src="/mochi-avatar-128.png" alt="" width={36} height={36} priority />
            <span>Mochi</span>
          </a>
          <a className="btn btn-ghost btn-sm" href={TAROT_PATH} data-cta="reveal_nav_tarot">{TAROT_ANNOUNCE.en.footer}</a>
        </div>
      </header>

      <main id="main">
        <section className="hero reveal-hero">
          <div className="wrap narrow">
            <p className="crumbs">
              <a href="/">Mochi</a>
              <span aria-hidden="true"> / </span>
              <a href={TAROT_PATH}>Tarot</a>
              <span aria-hidden="true"> / </span>
              <span aria-current="page">Read your cards</span>
            </p>
            <p className="eyebrow">🔮 {R.eyebrow}</p>
            <h1>
              <span className="grad">{R.h1}</span>
            </h1>
            <p className="lead">{R.lead}</p>
            <RevealForm />
            <p className="reveal-fine">{R.privacy} {R.disclaimer}</p>
          </div>
        </section>

        <section className="sec sec-tint" aria-labelledby="more-h">
          <div className="wrap narrow reveal-more">
            <Image src="/mochi-avatar-256.png" alt="" width={96} height={96} />
            <h2 id="more-h">{R.more.h2}</h2>
            <p className="sub">{R.more.body}</p>
            <div className="ctas center">
              <a className="btn btn-pink" href={TAROT_PATH} data-cta="reveal_more_tarot">{R.more.cta}</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <div><b>Mochi</b> · Open-source AI chatbots, powered by Flatkey.</div>
          <div className="foot-links">
            <a className="gh-link" href={REPO} {...ext} data-cta="reveal_footer_github">
              <GitHubIcon size={15} />
              GitHub<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <a href={TAROT_PATH}>{TAROT_ANNOUNCE.en.footer}</a>
            <a href={CHARACTER_AI_PATH}>{CHARACTER_AI_FOOTER.en}</a>
            <a href={privacyPathFor("en")}>{PRIVACY.en.footerLink}</a>
            <a href={termsPathFor("en")}>{TERMS.en.footerLink}</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
