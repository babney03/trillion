"use client";

// The paid plan: what it covers, subscribing through Stripe, managing it, and the
// "this is part of Keeper" panel shown where a paid feature would be.

import { createContext, useContext, useEffect, useState } from "react";
import { api, ApiError, Account } from "@/lib/account";
import type { KeelsonState } from "@/lib/store";
import { PLANS, PlanKind, price, covered, dollars, totalVessels, longDate, cheapestYearly } from "@/lib/plan";

export const PlanContext = createContext<{ paid: boolean; showPlans: () => void }>({ paid: true, showPlans: () => {} });
export const usePlan = () => useContext(PlanContext);

export function Locked({ what, children }: { what: string; children?: React.ReactNode }) {
  const { showPlans } = usePlan();
  return (
    <div className="locked no-print" role="note">
      <p>
        <b>{what} is part of Keeper.</b> $300 a year per boat, or $30 a month. Fleets: $1,200 a year for up to 5 boats, $2,000 for up to 10.
      </p>
      {children}
      <button className="btn btn--ink btn--small" onClick={showPlans}>
        See plans
      </button>
    </div>
  );
}

type Status = "idle" | "working" | "checking";

export default function PlanPanel({ state, account, setAccount }: { state: KeelsonState; account: Account | null; setAccount: (a: Account) => void }) {
  const vesselCount = Math.max(1, totalVessels(state));
  const [kind, setKind] = useState<PlanKind>(cheapestYearly(vesselCount));
  const [vessels, setVessels] = useState(vesselCount);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");

  // Back from Stripe: check the payment went through.
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("paid");
    if (!id || !account) return;
    let tries = 0;
    let stop = false;
    setStatus("checking");
    const check = async () => {
      try {
        const r = await api<{ paid: boolean; account: Account }>("/api/billing", { method: "POST", body: { action: "confirm", id } });
        if (stop) return;
        if (r.paid) {
          setAccount(r.account);
          setFlash(`Payment received, thank you. ${r.account.plan?.name} is on. Stripe emails you a receipt.`);
          setStatus("idle");
          history.replaceState(null, "", "/app/#boat");
          return;
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setStatus("idle");
          history.replaceState(null, "", "/app/#boat");
          return;
        }
      }
      if (++tries < 10) setTimeout(check, 3000);
      else {
        setStatus("idle");
        setError("We haven't seen the payment yet. If you paid, it can take a few minutes. Reload this page shortly, or contact us through the help centre.");
      }
    };
    check();
    return () => {
      stop = true;
    };
  }, [account?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  const pay = async (body: object) => {
    setError("");
    setStatus("working");
    try {
      const r = await api<{ url: string }>("/api/billing", { method: "POST", body });
      if (!r.url) throw new Error("no url");
      location.href = r.url;
    } catch (err) {
      setStatus("idle");
      setError(err instanceof ApiError ? err.message : "Couldn't start the payment. Please try again.");
    }
  };

  const plan = account?.plan;
  const n = covered(kind, vessels);
  const total = price(kind, n);
  const over = plan?.active && vesselCount > plan.vessels;
  const tooMany = kind === "fleet5-year" && vessels > 5;
  const best = cheapestYearly(vessels);
  const cheaper = kind !== "keeper-month" && !tooMany && best !== kind && price(best, covered(best, vessels)) < total ? best : null;

  return (
    <section className="panel plan" aria-labelledby="plan-h" id="plan">
      <h2 id="plan-h">Your plan</h2>
      {flash && (
        <p className="toast" role="status">
          {flash}
        </p>
      )}
      {status === "checking" && (
        <p className="toast" role="status">
          Checking your payment with Stripe…
        </p>
      )}

      {state.sample ? (
        <p className="muted">This is the sample vessel, so everything is unlocked for you to look around. Start your own vessel to pick a plan.</p>
      ) : plan?.active ? (
        <>
          <dl className="acct__facts">
            <div>
              <dt>Plan</dt>
              <dd>{plan.name}</dd>
            </div>
            <div>
              <dt>Covers</dt>
              <dd>
                {plan.vessels} vessel{plan.vessels === 1 ? "" : "s"}
              </dd>
            </div>
            <div>
              <dt>{plan.renews ? "Renews" : "Ends"}</dt>
              <dd>{longDate(plan.paidUntil)}</dd>
            </div>
          </dl>
          {over && (
            <p className="warn">
              You have {vesselCount} vessels and your plan covers {plan.vessels}. <a href="/help/#contact">Contact us</a> to add the others.
            </p>
          )}
          {plan.pastDue && (
            <p className="warn">The last renewal payment didn&rsquo;t go through. Stripe will try again. Update your card under Manage billing so nothing stops.</p>
          )}
          {plan.manage && account?.billingReady && (
            <div className="actions">
              <button className="btn" disabled={status !== "idle"} onClick={() => pay({ action: "manage" })}>
                {status === "working" ? "Opening Stripe…" : "Manage billing"}
              </button>
            </div>
          )}
          <p className="fine">
            {plan.renews
              ? `Renews on its own each ${plan.kind === "keeper-month" ? "month" : "year"}. Cancel any time under Manage billing, and the plan stays on until the end of the period you've paid for.`
              : "Your plan won't renew. It stays on until the date above, and you can start it again any time."}{" "}
            To change plan or add boats, <a href="/help/#contact">contact us</a>.
          </p>
        </>
      ) : (
        <>
          {plan && !plan.active && (
            <p className="warn">
              Your {plan.name} plan ended on {longDate(plan.paidUntil)}. Your records are all still here. Choose a plan to keep logging and issuing.
            </p>
          )}
          <p className="muted">
            Drafting is free. Keeper lets you issue and print the manual, keep records with photos and signatures, have crew sign off on their phones, and get
            reminders by email and in your calendar.
          </p>
          <fieldset className="plan__pick">
            <legend>Choose a plan</legend>
            {PLANS.map((p) => (
              <label key={p.kind} className="plan__opt">
                <input type="radio" name="plan-kind" checked={kind === p.kind} onChange={() => setKind(p.kind)} />
                <span>
                  <b>{p.name}</b>
                  <small>{p.blurb}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="field plan__n">
            <span>Vessels</span>
            <input type="number" min={1} max={200} value={vessels} onChange={(e) => setVessels(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} />
          </label>
          <p className="plan__total">
            {dollars(total)} <small>{kind === "keeper-month" ? "a month" : "a year"}, {n} vessel{n === 1 ? "" : "s"}, Canadian dollars</small>
          </p>
          {tooMany && <p className="warn">Fleet of 5 covers up to 5 vessels. For {vessels}, choose Keeper yearly or Fleet of 10.</p>}
          {cheaper && (
            <p className="fine">
              For {vessels} vessel{vessels === 1 ? "" : "s"}, {PLANS.find((p) => p.kind === cheaper)!.name} is cheaper at {dollars(price(cheaper, covered(cheaper, vessels)))} a year.{" "}
              <button type="button" className="btn btn--quiet btn--small" onClick={() => setKind(cheaper)}>
                Switch
              </button>
            </p>
          )}
          {!account ? (
            <p className="fine">Create a free account below first, so the plan is tied to you and works on every device you sign in to.</p>
          ) : account.billingReady ? (
            <div className="actions">
              <button className="btn btn--ink" disabled={status !== "idle" || tooMany} onClick={() => pay({ action: "checkout", kind, vessels: n })}>
                {status === "working" ? "Opening Stripe…" : `Subscribe for ${dollars(total)} ${kind === "keeper-month" ? "a month" : "a year"}`}
              </button>
            </div>
          ) : (
            <p className="fine">
              Card payments are being switched on. In the meantime, <a href="/help/#contact">contact us</a> under &ldquo;Plans and billing&rdquo; and we&rsquo;ll
              send you an invoice.
            </p>
          )}
          <p className="fine">
            You pay on Stripe&rsquo;s secure page; Keelson never sees your card. The plan renews on its own each {kind === "keeper-month" ? "month" : "year"} until you
            cancel, which you can do any time.
          </p>
        </>
      )}
      {error && (
        <p className="acct__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
