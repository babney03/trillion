"use client";

import { useEffect, useState } from "react";
import { api, Account, ApiError } from "@/lib/account";
import type { SyncStatus } from "@/lib/useKeelson";

const syncText: Record<SyncStatus, string> = {
  local: "Saved on this device only",
  syncing: "Saving to your account…",
  synced: "Saved to your account",
  offline: "No signal: changes will save to your account when you’re back online",
  error: "Couldn’t reach your account. Changes are safe on this device and will retry.",
};

export function SyncBadge({ account, sync }: { account: Account | null; sync: SyncStatus }) {
  if (!account) return null;
  const label = sync === "synced" ? "Saved" : sync === "syncing" ? "Saving" : sync === "offline" ? "Offline" : sync === "error" ? "Not saved" : "";
  if (!label) return null;
  return (
    <span className={`syncbadge syncbadge--${sync}`} title={syncText[sync]} role="status">
      {label}
    </span>
  );
}

function SignIn({ onDone, compact = false }: { onDone: (a: Account) => void; compact?: boolean }) {
  const [mode, setMode] = useState<"signup" | "login" | "forgot">(compact ? "login" : "signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [reminders, setReminders] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNote("");
    try {
      if (mode === "forgot") {
        await api("/api/forgot", { method: "POST", body: { email } });
        setNote("If there’s an account with that email, a reset link is on its way. Check your inbox.");
      } else {
        const r = await api<{ account: Account }>(mode === "signup" ? "/api/signup" : "/api/login", {
          method: "POST",
          body: { email, password, reminders },
        });
        onDone(r.account);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : navigator.onLine ? "Something went wrong. Please try again." : "You’re offline. Try again when you have signal.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="acct" onSubmit={submit}>
      {!compact && (
        <div className="seg acct__seg" role="tablist" aria-label="Account">
          <button type="button" role="tab" aria-selected={mode === "signup"} className="seg__btn" onClick={() => setMode("signup")}>
            Create account
          </button>
          <button type="button" role="tab" aria-selected={mode !== "signup"} className="seg__btn" onClick={() => setMode("login")}>
            Sign in
          </button>
        </div>
      )}
      <label className="field">
        <span>Email</span>
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      {mode !== "forgot" && (
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={mode === "signup" ? 8 : undefined}
            required
          />
          {mode === "signup" && <small>At least 8 characters.</small>}
        </label>
      )}
      {mode === "signup" && (
        <label className="act act--row">
          <input type="checkbox" checked={reminders} onChange={() => setReminders(!reminders)} />
          <span className="act__box" aria-hidden="true" />
          <span>Email me when things are coming due</span>
        </label>
      )}
      {error && (
        <p className="acct__error" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className="toast" role="status">
          {note}
        </p>
      )}
      <div className="actions">
        <button className="btn btn--ink" type="submit" disabled={busy}>
          {busy ? "One moment…" : mode === "signup" ? "Create account" : mode === "login" ? "Sign in" : "Send reset link"}
        </button>
        {mode === "login" && (
          <button type="button" className="btn btn--quiet btn--small" onClick={() => setMode("forgot")}>
            Forgot password?
          </button>
        )}
        {mode === "forgot" && (
          <button type="button" className="btn btn--quiet btn--small" onClick={() => setMode("login")}>
            Back to sign in
          </button>
        )}
        {compact && mode === "login" && (
          <button type="button" className="btn btn--quiet btn--small" onClick={() => setMode("signup")}>
            Create an account instead
          </button>
        )}
      </div>
    </form>
  );
}

export function SetupSignIn({ onDone }: { onDone: (a: Account) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="btn btn--quiet" onClick={() => setOpen(true)}>
        Already have an account? Sign in
      </button>
    );
  return (
    <div className="panel setup__signin">
      <h2>Sign in</h2>
      <SignIn compact onDone={onDone} />
    </div>
  );
}

function ResetPassword({ token, onDone }: { token: string; onDone: (a: Account) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="acct"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          const r = await api<{ account: Account }>("/api/reset", { method: "POST", body: { token, password } });
          history.replaceState(null, "", "/app/#boat");
          onDone(r.account);
        } catch (err) {
          setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>Choose a new password</h3>
      <label className="field">
        <span>New password</span>
        <input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
        <small>At least 8 characters.</small>
      </label>
      {error && (
        <p className="acct__error" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn--ink" type="submit" disabled={busy}>
        Save new password
      </button>
    </form>
  );
}

export default function AccountPanel({
  account,
  sync,
  onSignedIn,
  onSignedOut,
  setAccount,
}: {
  account: Account | null;
  sync: SyncStatus;
  onSignedIn: (a: Account) => void;
  onSignedOut: () => void;
  setAccount: (a: Account) => void;
}) {
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [flash, setFlash] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("reset")) setResetToken(q.get("reset"));
    if (q.get("verified") === "1") setFlash("Thanks, your email is confirmed. Reminders are on their way.");
    if (q.get("verified") === "0") setFlash("That confirmation link didn’t work. Use “Send the confirmation again” below.");
    if (q.get("verified")) history.replaceState(null, "", "/app/#boat");
  }, []);

  const patch = async (body: object) => {
    setError("");
    try {
      const r = await api<{ account: Account }>("/api/account", { method: "PATCH", body });
      setAccount(r.account);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t save that. Please try again.");
    }
  };

  return (
    <section className="panel" aria-labelledby="acct-h" id="account">
      <h2 id="acct-h">Account and reminders</h2>
      {flash && (
        <p className="toast" role="status">
          {flash}
        </p>
      )}

      {resetToken ? (
        <ResetPassword
          token={resetToken}
          onDone={(a) => {
            setResetToken(null);
            setFlash("Your password is changed and you’re signed in.");
            onSignedIn(a);
          }}
        />
      ) : !account ? (
        <>
          <p className="muted">
            Create a free account so your records are backed up and on any phone or computer you sign in to, and so Keelson can email you before
            things come due. Without one, everything stays on this device.
          </p>
          <SignIn onDone={onSignedIn} />
        </>
      ) : (
        <div className="acct">
          <dl className="acct__facts">
            <div>
              <dt>Signed in as</dt>
              <dd>{account.email}</dd>
            </div>
            <div>
              <dt>Your records</dt>
              <dd>{syncText[sync]}</dd>
            </div>
          </dl>

          <label className="act act--row">
            <input type="checkbox" checked={account.reminders} onChange={() => patch({ reminders: !account.reminders })} />
            <span className="act__box" aria-hidden="true" />
            <span>Email me when things are coming due (two weeks before, the day before, and a Monday round-up)</span>
          </label>

          {account.reminders && !account.emailReady && (
            <p className="muted small">Reminder emails start once Keelson switches on email. Until then, use Today and “Add to my calendar”.</p>
          )}
          {account.reminders && account.emailReady && !account.verified && (
            <div className="acct__verify">
              <p className="small">Check your inbox and confirm your email to start getting reminders.</p>
              <button
                className="btn btn--small"
                onClick={async () => {
                  setError("");
                  try {
                    await api("/api/account", { method: "POST" });
                    setFlash("Sent. Check your inbox (and junk folder).");
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : "Couldn’t send it. Please try again.");
                  }
                }}
              >
                Send the confirmation again
              </button>
            </div>
          )}

          {error && (
            <p className="acct__error" role="alert">
              {error}
            </p>
          )}

          <div className="actions">
            <button
              className="btn btn--small"
              onClick={async () => {
                await api("/api/logout", { method: "POST" }).catch(() => {});
                onSignedOut();
              }}
            >
              Sign out
            </button>
            {!deleting && (
              <button className="btn btn--quiet btn--small" onClick={() => setDeleting(true)}>
                Delete my account
              </button>
            )}
          </div>

          {deleting && (
            <form
              className="acct acct__delete"
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                try {
                  await api("/api/account", { method: "DELETE", body: { password: pw } });
                  setDeleting(false);
                  onSignedOut();
                  setFlash("Your account and its saved records are deleted. Your records are still on this device.");
                } catch (err) {
                  setError(err instanceof ApiError ? err.message : "Couldn’t delete the account. Please try again.");
                }
              }}
            >
              <p className="small">This deletes your account and the records saved to it. The copy on this device stays.</p>
              <label className="field">
                <span>Your password, to confirm</span>
                <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
              </label>
              <div className="actions">
                <button className="btn btn--small btn--danger" type="submit">
                  Delete account
                </button>
                <button type="button" className="btn btn--quiet btn--small" onClick={() => setDeleting(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
