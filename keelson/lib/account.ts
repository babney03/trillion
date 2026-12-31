// Talks to Keelson's account API (Netlify Functions under /api).

export interface Account {
  email: string;
  verified: boolean;
  reminders: boolean;
  emailReady: boolean; // the server can send email
  plan?: AccountPlan | null;
  billingReady?: boolean; // card payments are switched on
}

export interface AccountPlan {
  kind: "keeper-year" | "keeper-month" | "fleet5-year" | "fleet-year";
  name: string;
  vessels: number;
  paidUntil: string;
  active: boolean;
  renews: boolean; // the subscription renews on its own
  pastDue: boolean; // the last renewal charge failed; Stripe is retrying
  manage: boolean; // has a Stripe billing page
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? "GET",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Keelson": "1" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? "Something went wrong. Please try again.";
    throw new ApiError(msg, res.status);
  }
  return data as T;
}
