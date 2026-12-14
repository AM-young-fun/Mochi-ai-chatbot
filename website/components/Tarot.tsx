import Image from "next/image";
import { GitHubIcon } from "./GitHubIcon";
import { CHARACTER_AI_FOOTER, CHARACTER_AI_PATH } from "@/lib/character-ai";
import { TAROT, TAROT_ANNOUNCE, TAROT_GALLERY, TAROT_PATH } from "@/lib/tarot";
import { TAROT_REVEAL_PATH } from "@/lib/tarot-reveal";
import { DEPLOY } from "@/lib/deploy";
import { PRIVACY } from "@/lib/privacy";
import { TERMS } from "@/lib/terms";
import { RAILWAY_DEPLOY, REPO, deployPathFor, flatkeyKeyUrl, privacyPathFor, tarotUrl, termsPathFor, urlFor } from "@/lib/site";

const T = TAROT;
const LANG = "en" as const;

const PLATFORMS: [string, string][] = [
  ["Telegram", "#27A7E7"],
  ["Discord", "#5865F2"],
  ["Slack", "#4A154B"],
  ["QQ", "#12B7F5"],
  ["LINE", "#06C755"],
  ["Website", "#ff6fae"],
];

const ext = { target: "_blank", rel: "noopener" } as const;
const fk = (spot: string) => flatkeyKeyUrl(spot, LANG);

function NewTab({ children }: { children: string }) {
  return (
    <>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </>
  );
}

/** English feature page announcing Mochi's tarot readings. Reuses the .cai page styles. */
export function TarotPage() {
  const pageUrl = tarotUrl();
  const home = urlFor(LANG);
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: T.faq.items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  const crumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Mochi", item: home },
      { "@type": "ListItem", position: 2, name: "Tarot readings", item: pageUrl },
    ],
  };

  return (
    <div className="cai tarot">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([crumbLd, faqLd]).replace(/</g, "\\u003c") }} />
      <a className="skip" href="#main">Skip to content</a>
      <header className="nav">
        <div className="wrap nav-in">
          <a className="brand" href="/">
            <Image src="/mochi-avatar-128.png" alt="" width={36} height={36} priority />
            <span>Mochi</span>
          </a>
          <nav className="links" aria-label="On this page">
            <a href="#demo">{T.nav.demo}</a>
            <a href="#how">{T.nav.how}</a>
            <a href="#deck">{T.nav.deck}</a>
            <a href="#start">{T.nav.setup}</a>
            <a href="#faq">{T.nav.faq}</a>
          </nav>
          <a className="btn btn-pink btn-sm cai-nav-cta" href="#start" data-cta="tarot_nav">{T.nav.cta}</a>
        </div>
      </header>
      <nav className="cai-jump" aria-label="On this page">
        <a href="#demo">{T.nav.demo}</a>
        <a href="#how">{T.nav.how}</a>
        <a href="#deck">{T.nav.deck}</a>
        <a href="#start">{T.nav.setup}</a>
        <a href="#faq">{T.nav.faq}</a>
      </nav>

      <main id="main">
        <section className="hero cai-hero">
          <div className="wrap cai-hero-grid">
            <div>
              <p className="crumbs">
                <a href="/">Mochi</a>
                <span aria-hidden="true"> / </span>
                <span aria-current="page">Tarot readings</span>
              </p>
              <p className="eyebrow">🔮 {T.eyebrow}</p>
              <h1>
                {T.h1Lines.map((line, i) => (
                  <span key={line} className="cai-h1-line">
                    {i === T.h1Lines.length - 1 ? <span className="grad">{line}</span> : line}
                  </span>
                ))}
              </h1>
              <p className="lead">{T.lead}</p>
              <div className="ctas">
                <a className="btn btn-pink" href="#start" data-cta="tarot_hero_start">{T.heroCta}</a>
                <a className="btn btn-ghost" href="#demo" data-cta="tarot_hero_demo">{T.demoCta}</a>
              </div>
              <div className="platforms">
                <span>{T.runsOn}</span>
                {PLATFORMS.map(([name, col]) => (
                  <i key={name} style={{ ["--c" as string]: col }}>{name}</i>
                ))}
              </div>
            </div>
            <div className="tarot-hero-art" aria-hidden="true">
              <Image className="tarot-fan tarot-fan-l" src="/tarot/major-17-star.jpg" alt="" width={640} height={960} priority />
              <Image className="tarot-fan tarot-fan-c" src="/tarot/cups-03.jpg" alt="" width={640} height={960} priority />
              <Image className="tarot-fan tarot-fan-r" src="/tarot/major-19-sun.jpg" alt="" width={640} height={960} priority />
            </div>
          </div>
        </section>

        <section id="demo" className="sec sec-tint" aria-labelledby="demo-h">
          <div className="wrap">
            <h2 id="demo-h">{T.demo.h2}</h2>
            <p className="sub">{T.demo.sub}</p>
            <div className="cai-split tarot-demo">
              <figure className="tarot-phone">
                <Image src="/tarot/telegram-demo.jpg" alt={T.demo.shotAlt} width={908} height={1174} sizes="(max-width: 800px) 92vw, 440px" />
                <figcaption>{T.demo.caption}</figcaption>
              </figure>
              <ol className="cai-steps">
                {T.demo.points.map((p) => (
                  <li key={p.t}>
                    <h3>{p.t}</h3>
                    <p>{p.b}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section id="how" className="sec" aria-labelledby="how-h">
          <div className="wrap">
            <h2 id="how-h">{T.how.h2}</h2>
            <p className="sub">{T.how.sub}</p>
            <div className="grid4">
              {T.how.items.map((item) => (
                <article key={item.t} className="card">
                  <div className="ico" aria-hidden="true">{item.icon}</div>
                  <h3>{item.t}</h3>
                  <p>{item.b}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="deck" className="sec sec-tint" aria-labelledby="deck-h">
          <div className="wrap">
            <h2 id="deck-h">{T.deck.h2}</h2>
            <p className="sub">{T.deck.sub}</p>
            <ul className="tarot-gallery">
              {TAROT_GALLERY.map((c) => (
                <li key={c.file}>
                  <Image src={`/tarot/${c.file}`} alt={`${c.name} tarot card, illustrated in Mochi's anime style`} width={640} height={960} sizes="(max-width: 800px) 44vw, 200px" />
                  <span>{c.name}</span>
                </li>
              ))}
            </ul>
            <p className="tarot-note">{T.deck.note}</p>
            <p className="tarot-note">
              {T.deck.printed}{" "}
              <a href={TAROT_REVEAL_PATH} data-cta="tarot_deck_reveal">{T.deck.printedCta}</a>
            </p>
          </div>
        </section>

        <section className="sec" aria-labelledby="groups-h">
          <div className="wrap narrow">
            <h2 id="groups-h">{T.groups.h2}</h2>
            <div className="cai-essay">
              {T.groups.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </div>
        </section>

        <section id="start" className="sec sec-tint" aria-labelledby="start-h">
          <div className="wrap narrow">
            <h2 id="start-h">{T.setup.h2}</h2>
            <p className="sub">{T.setup.sub}</p>
            <ol className="cai-steps">
              <li>
                <h3>{T.setup.steps[0].t}</h3>
                <p>{T.setup.steps[0].b}</p>
                <div className="cai-actions">
                  <a className="btn btn-sm btn-pink" href="/#get-started" data-cta="tarot_step_guide">{T.guideCta}</a>
                  <a className="btn btn-sm btn-railway" href={RAILWAY_DEPLOY} {...ext} data-cta="tarot_step_railway">
                    <NewTab>{T.deployCta}</NewTab>
                  </a>
                  <a className="btn btn-sm btn-ghost" href={fk("tarot_step_key")} {...ext} data-cta="tarot_step_key">
                    <NewTab>{T.keyCta}</NewTab>
                  </a>
                </div>
              </li>
              {T.setup.steps.slice(1).map((step) => (
                <li key={step.t}>
                  <h3>{step.t}</h3>
                  <p>{step.b}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="faq" className="sec" aria-labelledby="faq-h">
          <div className="wrap narrow">
            <h2 id="faq-h">{T.faq.h2}</h2>
            {T.faq.items.map((item) => (
              <details key={item.q} className="faq">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="sec final">
          <div className="wrap final-in">
            <Image src="/mochi-avatar-256.png" alt="" width={120} height={120} />
            <h2>{T.final.h2}</h2>
            <p className="sub">{T.final.sub}</p>
            <div className="ctas center">
              <a className="btn btn-pink" href="/#get-started" data-cta="tarot_final_guide">{T.guideCta}</a>
              <a className="btn btn-ghost" href={REPO} {...ext} data-cta="tarot_final_github">
                <GitHubIcon size={16} />
                <NewTab>{T.githubCta}</NewTab>
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <div><b>Mochi</b> · Open-source AI chatbots, powered by Flatkey.</div>
          <div className="foot-links">
            <a className="gh-link" href={REPO} {...ext} data-cta="tarot_footer_github"><GitHubIcon size={15} /><NewTab>GitHub</NewTab></a>
            <a href="/blog" data-cta="tarot_footer_blog">Blog</a>
            <a href={TAROT_PATH} aria-current="page">{TAROT_ANNOUNCE.en.footer}</a>
            <a href={CHARACTER_AI_PATH}>{CHARACTER_AI_FOOTER.en}</a>
            <a href={deployPathFor(LANG)}>{DEPLOY.en.footerLink}</a>
            <a href={privacyPathFor(LANG)}>{PRIVACY.en.footerLink}</a>
            <a href={termsPathFor(LANG)}>{TERMS.en.footerLink}</a>
            <a href={fk("tarot_footer")} {...ext} data-cta="tarot_footer_key"><NewTab>Get a Flatkey key</NewTab></a>
          </div>
        </div>
      </footer>
    </div>
  );
}
