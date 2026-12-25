"use client";

// The crew member's side of a sign-off link, opened on their own phone. No
// account: the link itself is the key. They read what they were shown, tick
// each statement, and sign with their name.

import { useEffect, useState } from "react";
import Brand from "./Brand";
import SignaturePad from "./SignaturePad";
import type { Signature } from "@/lib/store";
import { api } from "@/lib/account";
import { formatDate } from "@/lib/store";

interface View {
  status: "waiting" | "signed" | "expired";
  vesselName: string;
  officialNumber: string;
  company: string;
  crewName: string;
  role: string;
  shownBy: string;
  expires: string;
  content: { policy: string; procedures: { title: string; steps: string[] }[]; equipment: string[]; items: string[] };
  signed?: { name: string; at: string };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function CrewSign() {
  const [token, setToken] = useState("");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [ticks, setTicks] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [sig, setSig] = useState<Signature | undefined>();
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    const t = location.hash.replace("#", "");
    setToken(t);
    if (!t) {
      setError("This page needs the full sign-off link. Open the link your skipper sent you.");
      return;
    }
    api<View>(`/api/sign?t=${encodeURIComponent(t)}`)
      .then((v) => {
        setView(v);
        setName(v.crewName);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "This link couldn't be opened."));
  }, []);

  const sign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!view) return;
    setBusy(true);
    setFormError("");
    try {
      const res = await api<{ signed: { name: string; at: string } }>(`/api/sign?t=${encodeURIComponent(token)}`, {
        method: "POST",
        body: { name, items: ticks, note, signature: sig },
      });
      setView({ ...view, status: "signed", signed: res.signed });
      window.scrollTo({ top: 0 });
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "That didn't go through. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const first = view?.crewName.split(" ")[0] ?? "";
  const allTicked = !!view && view.content.items.every((i) => ticks.includes(i));
  const lines = `Tick all ${view?.content.items.length ?? 0} lines`;
  const hint = !allTicked && !sig ? `${lines} and draw your signature to sign.` : !allTicked ? `${lines} to sign.` : !sig ? "Draw your signature to sign." : "";

  return (
    <div className="app crewsign">
      <header className="bar bar--setup">
        <Brand />
      </header>
      <main className="screen" id="main">
        {!view && !error && <p className="muted">Opening your sign-off…</p>}

        {error && (
          <section className="panel">
            <h1 className="screen__h1">Safety sign-off</h1>
            <p>{error}</p>
          </section>
        )}

        {view && view.status === "signed" && view.signed && (
          <section className="panel crewsign__done" role="status">
            <h1 className="screen__h1">Signed. Thanks{first ? `, ${first}` : ""}.</h1>
            <p>
              <b>{view.signed.name}</b> signed the safety familiarization for <b>{view.vesselName}</b> on {when(view.signed.at).replace(/\.$/, "")}.
            </p>
            <p className="muted">
              {view.shownBy || "Your skipper"} will see it in the vessel&rsquo;s records. There&rsquo;s nothing more to do. You can close this page.
            </p>
          </section>
        )}

        {view && view.status === "expired" && (
          <section className="panel">
            <h1 className="screen__h1">This link has expired</h1>
            <p>It was good until {formatDate(view.expires.slice(0, 10))}. Ask {view.shownBy || "your skipper"} to send you a new one.</p>
          </section>
        )}

        {view && view.status === "waiting" && (
          <form className="crewsign__form" onSubmit={sign}>
            <div className="crewsign__intro">
              <p className="crewsign__eyebrow">Safety sign-off</p>
              <h1 className="screen__h1">{view.vesselName}</h1>
              <p className="muted">
                {[view.company, view.officialNumber && `Official number ${view.officialNumber}`].filter(Boolean).join(" · ")}
              </p>
              <p className="lead">
                Hi {first}. {view.shownBy || "Your skipper"} has walked you through the boat. Read this page, tick each line that&rsquo;s true, and
                sign with your name. It goes into the vessel&rsquo;s safety records.
              </p>
              <p className="muted small">
                If anything wasn&rsquo;t covered, don&rsquo;t sign yet. Ask {view.shownBy || "your skipper"} to go over it first.
              </p>
            </div>

            {view.content.policy && (
              <section className="panel">
                <h2>Safety policy</h2>
                <blockquote className="crewsign__policy">{view.content.policy}</blockquote>
              </section>
            )}

            {view.content.equipment.length > 0 && (
              <section className="panel">
                <h2>Safety equipment on board</h2>
                <p className="muted">You should know where each of these is kept and how to use it.</p>
                <ul className="crewsign__list">
                  {view.content.equipment.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </section>
            )}

            {view.content.procedures.length > 0 && (
              <section className="panel">
                <h2>Emergency procedures</h2>
                <p className="muted">What everyone on board does in each emergency.</p>
                {view.content.procedures.map((p) => (
                  <div key={p.title} className="crewsign__proc">
                    <h3>{p.title}</h3>
                    <ol>
                      {p.steps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </section>
            )}

            <section className="panel crewsign__sign">
              <h2>Sign</h2>
              <fieldset className="q">
                <legend>Tick each line that&rsquo;s true</legend>
                <div className="crewsign__ticks">
                  {view.content.items.map((it) => (
                    <label key={it} className="act act--row">
                      <input
                        type="checkbox"
                        checked={ticks.includes(it)}
                        onChange={() => setTicks((t) => (t.includes(it) ? t.filter((x) => x !== it) : [...t, it]))}
                      />
                      <span className="act__box" aria-hidden="true" />
                      <span>{it}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="field">
                <span>Your full name</span>
                <input type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
              </label>
              <SignaturePad label="Sign with your finger" value={sig} onChange={setSig} />
              <label className="field">
                <span>Anything to add? (optional)</span>
                <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A question, or something you'd like shown again" />
              </label>
              {formError && (
                <p className="acct__error" role="alert">
                  {formError}
                </p>
              )}
              <button className="btn btn--ink" type="submit" disabled={busy || !allTicked || name.trim().length < 2 || !sig}>
                {busy ? "Signing…" : "Sign"}
              </button>
              {hint && <p className="muted small">{hint}</p>}
            </section>
          </form>
        )}

        <p className="muted small crewsign__foot">
          Keelson keeps safety records for small commercial boats. Only your name, your signature, the time you signed and any note you add are saved, in this
          vessel&rsquo;s records.
        </p>
      </main>
    </div>
  );
}
