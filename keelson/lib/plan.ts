// Paid plans, as the app sees them. Prices must match netlify/lib/billing.mts.
import type { Account, AccountPlan } from "./account";
import type { KeelsonState } from "./store";
import { allClients } from "./clients";

export type PlanKind = AccountPlan["kind"];

export const PLANS: { kind: PlanKind; name: string; blurb: string }[] = [
  { kind: "keeper-year", name: "Keeper, yearly", blurb: "$300 per vessel, per year" },
  { kind: "keeper-month", name: "Keeper, monthly", blurb: "$30 per vessel, per month" },
  { kind: "fleet5-year", name: "Fleet of 5", blurb: "$1,200 a year for up to 5 vessels" },
  { kind: "fleet-year", name: "Fleet of 10", blurb: "$2,000 a year for up to 10 vessels, then $200 each" },
];

// In cents.
export function price(kind: PlanKind, vessels: number): number {
  const n = Math.max(1, Math.floor(vessels || 1));
  if (kind === "keeper-year") return 30000 * n;
  if (kind === "keeper-month") return 3000 * n;
  if (kind === "fleet5-year") return 120000;
  return 200000 + 20000 * Math.max(0, n - 10);
}

export function covered(kind: PlanKind, vessels: number): number {
  const n = Math.max(1, Math.floor(vessels || 1));
  if (kind === "fleet5-year") return 5;
  if (kind === "fleet-year") return Math.max(10, n);
  return n;
}

// The cheapest yearly plan for this many vessels.
export function cheapestYearly(n: number): PlanKind {
  const opts: PlanKind[] = n <= 5 ? ["keeper-year", "fleet5-year", "fleet-year"] : ["keeper-year", "fleet-year"];
  return opts.reduce((best, k) => (price(k, covered(k, n)) < price(best, covered(best, n)) ? k : best));
}

export const dollars = (cents: number) => "$" + (cents / 100).toLocaleString("en-CA", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

// Every vessel in the account, across all client files.
export const totalVessels = (s: KeelsonState) => allClients(s).reduce((n, c) => n + c.data.vessels.length, 0);

// The sample vessel is always unlocked, so people can look around.
export const isPaid = (s: KeelsonState, a: Account | null) => !!s.sample || !!a?.plan?.active;

export const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
