"use client";

// The paid plan: what it covers, paying with Square, renewing, and the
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

  // Back from Square: check the payment went through.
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
          setFlash(`Payment received, thank you. ${r.account.plan?.name} is on until ${longDate(r.account.plan!.paidUntil)}.`);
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
          Checking your payment with Square…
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
              <dt>Paid until</dt>
              <dd>{longDate(plan.paidUntil)}</dd>
            </div>
          </dl>
          {over && (
            <p className="warn">
              You have {vesselCount} vessels and your plan covers {plan.vessels}. <a href="/help/#contact">Contact us</a> to add the others.
            </p>
          )}
          {plan.canRenew && (
            <div className="actions">
              <button className="btn btn--ink" disabled={status !== "idle" || !account?.billingReady} onClick={() => pay({ action: "renew" })}>
                Renew for {dollars(price(plan.kind, plan.vessels))}
              </button>
            </div>
          )}
          <p className="fine">
            Plans don&rsquo;t renew on their own. Keelson shows a Renew button near the end of each {plan.kind === "keeper-month" ? "month" : "year"}. To change
            plan or add boats, <a href="/help/#contact">contact us</a>.
          </p>
        </>
      ) : (
        <>
          {plan && !plan.active && (
            <p className="warn">
              Your {plan.name} plan ended on {longDate(plan.paidUntil)}. Your records are all still here. Renew to keep logging and issuing.
            </p>
          )}
          <p className="muted">
            Drafting is free. Keeper lets you issue and print the manual, keep records with photos and signatures, have crew sign off on their phones, and get
            reminders by email and in your calendar.
          </p>
          {plan && !plan.active && account?.billingReady && (
            <div className="actions">
              <button className="btn btn--ink" disabled={status !== "idle"} onClick={() => pay({ action: "renew" })}>
                Renew {plan.name} for {dollars(price(plan.kind, plan.vessels))}
              </button>
            </div>
          )}
          <fieldset className="plan__pick">
            <legend>{plan ? "Or choose a plan" : "Choose a plan"}</legend>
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
            {dollars(total)} <small>{kind === "keeper-month" ? "for one month" : "for one year"}, {n} vessel{n === 1 ? "" : "s"}, Canadian dollars</small>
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
                {status === "working" ? "Opening Square…" : `Pay ${dollars(total)} with Square`}
              </button>
            </div>
          ) : (
            <p className="fine">
              Card payments are being switched on. In the meantime, <a href="/help/#contact">contact us</a> under &ldquo;Plans and billing&rdquo; and we&rsquo;ll
              send you an invoice.
            </p>
          )}
          <p className="fine">You pay on Square&rsquo;s secure page. Keelson never sees your card.</p>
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
