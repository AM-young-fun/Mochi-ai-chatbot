"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_QUESTION,
  REVEAL,
  SPREADS,
  TAROT_REVEAL_API,
  positionsFor,
  type RevealErrorCode,
  type RevealResult,
  type Spread,
} from "@/lib/tarot-reveal";

const R = REVEAL;
const MAX_SIDE = 1600;

/**
 * The photo → shrunk JPEG data URL. Drawing an <img> applies the photo's EXIF rotation in current browsers,
 * which matters: an unrotated phone photo would make every card look sideways or reversed.
 */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

type State =
  | { step: "pick" }
  | { step: "ready"; photo: string }
  | { step: "reading"; photo: string }
  | { step: "done"; photo: string; result: RevealResult }
  | { step: "error"; photo?: string; code: RevealErrorCode };

export function RevealForm() {
  const [state, setState] = useState<State>({ step: "pick" });
  const [spread, setSpread] = useState<Spread>("auto");
  const [question, setQuestion] = useState("");
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.step === "done" || state.step === "error") resultRef.current?.focus();
  }, [state.step]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setState({ step: "ready", photo: await shrink(file) });
    } catch {
      setState({ step: "error", code: "bad_image" });
    }
  }

  async function read(photo: string) {
    setState({ step: "reading", photo });
    try {
      const res = await fetch(TAROT_REVEAL_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: photo, question, spread }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.cards)) return setState({ step: "done", photo, result: data as RevealResult });
      const code = (data.error in R.errors ? data.error : "upstream") as RevealErrorCode;
      setState({ step: "error", photo, code });
    } catch {
      setState({ step: "error", photo, code: "upstream" });
    }
  }

  const photo = state.step === "pick" ? undefined : state.photo;
  const pickers = (
    <div className="ctas reveal-pick">
      <button type="button" className={photo ? "btn btn-ghost" : "btn btn-pink"} onClick={() => camera.current?.click()} data-cta="reveal_take_photo">
        📷 {photo ? R.retake : R.take}
      </button>
      <button type="button" className="btn btn-ghost" onClick={() => library.current?.click()} data-cta="reveal_pick_photo">
        {R.pick}
      </button>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
      <input ref={library} type="file" accept="image/*" hidden onChange={onFile} />
    </div>
  );

  return (
    <div className="reveal-box">
      {state.step === "pick" && (
        <>
          <h2 className="reveal-h">{R.tips.h2}</h2>
          <ol className="reveal-tips">
            {R.tips.items.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
          {pickers}
        </>
      )}

      {photo && (
        // A data URL from the visitor's own camera: next/image has nothing to optimize here.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="reveal-photo" src={photo} alt="Your photo of the cards you drew" />
      )}

      {state.step === "ready" && (
        <form
          className="reveal-form"
          onSubmit={(e) => {
            e.preventDefault();
            read(state.photo);
          }}
        >
          <fieldset>
            <legend>{R.spreadLabel}</legend>
            {SPREADS.map((s) => (
              <label key={s.id} className={spread === s.id ? "reveal-spread on" : "reveal-spread"}>
                <input type="radio" name="spread" value={s.id} checked={spread === s.id} onChange={() => setSpread(s.id)} />
                <b>{s.label}</b>
                <span>{s.hint}</span>
              </label>
            ))}
          </fieldset>
          <label className="reveal-q">
            <span>{R.questionLabel}</span>
            <textarea
              value={question}
              maxLength={MAX_QUESTION}
              rows={2}
              placeholder={R.questionPlaceholder}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <div className="ctas">
            <button type="submit" className="btn btn-pink" data-cta="reveal_submit">🔮 {R.submit}</button>
          </div>
          {pickers}
        </form>
      )}

      {state.step === "reading" && (
        <p className="reveal-wait" role="status">
          <span className="reveal-spinner" aria-hidden="true" />
          {R.reading}
        </p>
      )}

      {state.step === "done" && (
        <div className="reveal-result" ref={resultRef} tabIndex={-1} aria-labelledby="reading-h">
          <h2 id="reading-h">{R.resultH2}</h2>
          <ol className="reveal-cards">
            {state.result.cards.map((c, i) => {
              const pos = positionsFor(spread, state.result.cards.length);
              return (
                <li key={`${c.name}-${i}`}>
                  {pos && <small>{pos[i]}</small>}
                  <b>{c.name}</b>
                  <span>{c.reversed ? "Reversed" : "Upright"}</span>
                </li>
              );
            })}
          </ol>
          <div className="reveal-reading">
            {state.result.reading.split(/\n\s*\n/).map((p, i) => (
              <p key={i}>{p.trim()}</p>
            ))}
          </div>
          <p className="reveal-fine">{R.wrongCards}</p>
          <div className="ctas">
            <button
              type="button"
              className="btn btn-pink"
              onClick={() => {
                setQuestion("");
                setState({ step: "pick" });
              }}
              data-cta="reveal_again"
            >
              {R.again}
            </button>
          </div>
        </div>
      )}

      {state.step === "error" && (
        <div className="reveal-result" ref={resultRef} tabIndex={-1} role="alert">
          <p className="reveal-error">{R.errors[state.code]}</p>
          {state.photo && state.code === "upstream" && (
            <div className="ctas">
              <button type="button" className="btn btn-pink" onClick={() => read(state.photo!)} data-cta="reveal_retry">
                {R.submit}
              </button>
            </div>
          )}
          {pickers}
        </div>
      )}
    </div>
  );
}
