"use client";

// One crew member's familiarization status on this vessel, and the sign-off
// link the master sends them once they've been walked through the boat.

import { useState } from "react";
import { usePlan } from "./Plan";
import type { Account } from "@/lib/account";
import { KeelsonState, Vessel, Crew, formatDate } from "@/lib/store";
import { SignoffItem, createSignoff, cancelSignoff, signLink, signedTime } from "@/lib/signoffs";

export default function CrewSignoff({
  state,
  vessel,
  crew,
  account,
  links,
  setLinks,
}: {
  state: KeelsonState;
  vessel: Vessel;
  crew: Crew;
  account: Account | null;
  links: SignoffItem[];
  setLinks: (fn: (l: SignoffItem[]) => SignoffItem[]) => void;
}) {
  const [step, setStep] = useState<"idle" | "form" | "link">("idle");
  const [shownBy, setShownBy] = useState(state.company.shipManager);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  const fam = state.records
    .filter((r) => r.kind === "familiarization" && r.vesselId === vessel.id && r.title === crew.name)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const waiting = links.find((l) => l.crewId === crew.id && l.vesselId === vessel.id && l.status === "waiting");
  const plan = usePlan();
  const canSend = !!account && !state.sample && plan.paid;
  const first = crew.name.split(" ")[0];

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const res = await createSignoff(state, vessel, crew, shownBy.trim());
      setLinks((l) => [res.item, ...l.filter((x) => !(x.crewId === crew.id && x.vesselId === vessel.id && x.status === "waiting"))]);
      setUrl(signLink(res.token));
      setStep("link");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true);
    try {
      await cancelSignoff(id);
      setLinks((l) => l.filter((x) => x.id !== id));
      setStep("idle");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const message = `Hi ${first}, here's your safety sign-off for ${vessel.name}. Have a read and sign it on your phone: ${url}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setErr("Couldn't copy. Press and hold the link to copy it.");
    }
  };

  return (
    <div className="signoff">
      <p className="signoff__status">
        {fam ? (
          <>
            <span className="mark mark--ok">Familiarized</span> {formatDate(fam.date)} on {vessel.name}
            {fam.signoff ? `, signed on their own phone at ${signedTime(fam.signoff.at).split(", ").pop()}` : ""}
          </>
        ) : (
          <>
            <span className="mark mark--soon">Not yet</span> No familiarization on {vessel.name}
          </>
        )}
      </p>

      {waiting && step !== "link" && (
        <p className="signoff__wait">
          Link sent {formatDate(waiting.created.slice(0, 10))}. Waiting for {first} to sign. It expires {formatDate(waiting.expires.slice(0, 10))}.{" "}
          <button className="btn btn--quiet btn--small" disabled={busy} onClick={() => cancel(waiting.id)}>
            Cancel link
          </button>
        </p>
      )}

      {canSend && step === "idle" && (
        <button className="btn btn--small" onClick={() => setStep("form")}>
          {waiting ? "Send a new link" : fam ? "Send a new sign-off link" : "Send sign-off link"}
        </button>
      )}

      {canSend && step === "form" && (
        <div className="signoff__form">
          <p>
            Walk {first} through {vessel.name} first: where the safety equipment is, what to do in each emergency, and their duties. Then send this
            link so they can read it and sign on their own phone. It lands in Records when they do.
          </p>
          <label className="field">
            <span>Shown by</span>
            <input type="text" value={shownBy} onChange={(e) => setShownBy(e.target.value)} />
          </label>
          {waiting && <p className="muted small">This replaces the link you sent before.</p>}
          <div className="actions">
            <button className="btn btn--ink btn--small" disabled={busy || !shownBy.trim()} onClick={create}>
              {busy ? "Making the link…" : "Make the link"}
            </button>
            <button className="btn btn--quiet btn--small" onClick={() => setStep("idle")}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {step === "link" && url && (
        <div className="signoff__form">
          <label className="field">
            <span>Sign-off link for {first}</span>
            <input type="text" readOnly value={url} onFocus={(e) => e.target.select()} />
            <small>It works once and expires in 30 days. Anyone with the link can sign, so send it only to {first}.</small>
          </label>
          <div className="actions">
            {typeof navigator !== "undefined" && "share" in navigator && (
              <button
                className="btn btn--ink btn--small"
                onClick={() => navigator.share({ title: `Safety sign-off for ${vessel.name}`, text: message.replace(url, "").trim(), url }).catch(() => {})}
              >
                Share
              </button>
            )}
            <a className="btn btn--small" href={`sms:?&body=${encodeURIComponent(message)}`}>
              Text it
            </a>
            <button className="btn btn--small" onClick={copy}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <button className="btn btn--quiet btn--small" onClick={() => setStep("idle")}>
              Done
            </button>
          </div>
        </div>
      )}

      {!state.sample && !plan.paid && step === "idle" && (
        <button className="btn btn--small btn--quiet" onClick={plan.showPlans}>
          Send sign-off link (Keeper)
        </button>
      )}

      {err && (
        <p className="acct__error" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}
