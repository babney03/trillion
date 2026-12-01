"use client";

// The app's state, saved on the device and, when signed in, synced to the
// operator's Keelson account. Works offline: changes queue up and sync when
// the connection comes back.

import { useCallback, useEffect, useRef, useState } from "react";
import { KeelsonState, KEY, emptyState, loadLocal, migrate } from "./store";
import { api, Account } from "./account";

const META_KEY = "keelson:sync";

export type SyncStatus = "local" | "syncing" | "synced" | "offline" | "error";

interface SyncMeta {
  localUpdatedAt: number; // ms, when this device last changed the data
  syncedAt: number; // ms, server updatedAt we last matched
}

function readMeta(): SyncMeta {
  try {
    return { localUpdatedAt: 0, syncedAt: 0, ...JSON.parse(localStorage.getItem(META_KEY) || "{}") };
  } catch {
    return { localUpdatedAt: 0, syncedAt: 0 };
  }
}

function writeMeta(m: SyncMeta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(m));
  } catch {
    /* ignore */
  }
}

const hasData = (s: KeelsonState) => s.vessels.length > 0 && !s.sample;

export function useKeelson() {
  const [state, setState] = useState<KeelsonState>(emptyState);
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [sync, setSync] = useState<SyncStatus>("local");
  const meta = useRef<SyncMeta>({ localUpdatedAt: 0, syncedAt: 0 });
  const fromServer = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<KeelsonState>(state);
  latest.current = state;

  const push = useCallback(async () => {
    const s = latest.current;
    if (!hasData(s)) return;
    if (!navigator.onLine) {
      setSync("offline");
      return;
    }
    setSync("syncing");
    try {
      const res = await api<{ updatedAt: number }>("/api/state", { method: "PUT", body: { state: s, updatedAt: meta.current.localUpdatedAt } });
      meta.current = { ...meta.current, syncedAt: res.updatedAt };
      writeMeta(meta.current);
      setSync("synced");
    } catch (e) {
      setSync(navigator.onLine ? "error" : "offline");
    }
  }, []);

  // Pull from the server after sign-in or on start; the newer copy wins.
  const pull = useCallback(async () => {
    setSync("syncing");
    try {
      const res = await api<{ state: KeelsonState | null; updatedAt: number }>("/api/state");
      const local = latest.current;
      if (res.state && (!hasData(local) || res.updatedAt > meta.current.localUpdatedAt)) {
        fromServer.current = true;
        setState(migrate({ ...emptyState(), ...res.state }));
        meta.current = { localUpdatedAt: res.updatedAt, syncedAt: res.updatedAt };
        writeMeta(meta.current);
        setSync("synced");
      } else if (hasData(local) && meta.current.localUpdatedAt > res.updatedAt) {
        await push();
      } else {
        setSync("synced");
      }
    } catch {
      setSync(navigator.onLine ? "error" : "offline");
    }
  }, [push]);

  // Start: local copy first, then check for an account.
  useEffect(() => {
    fromServer.current = true; // loading the saved copy is not a new change
    setState(loadLocal());
    meta.current = readMeta();
    setReady(true);
    api<{ account: Account | null }>("/api/me")
      .then((r) => {
        if (r.account) {
          setAccount(r.account);
          pull();
        }
      })
      .catch(() => {
        /* offline or no server: stay local */
      });
  }, [pull]);

  // Save locally on every change; queue a sync when signed in. Only a real
  // edit (a new state object) counts, not a re-render for sign-in.
  const lastState = useRef<KeelsonState | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (state === lastState.current) return;
    lastState.current = state;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked */
    }
    if (fromServer.current) {
      fromServer.current = false;
      return;
    }
    meta.current = { ...meta.current, localUpdatedAt: Date.now() };
    writeMeta(meta.current);
    if (account && hasData(state)) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(push, 1500);
    }
  }, [state, ready, account, push]);

  // Retry when the connection comes back.
  useEffect(() => {
    if (!account) return;
    const retry = () => {
      if (meta.current.localUpdatedAt > meta.current.syncedAt) push();
      else setSync("synced");
    };
    window.addEventListener("online", retry);
    const id = setInterval(() => {
      if (navigator.onLine && meta.current.localUpdatedAt > meta.current.syncedAt) push();
    }, 60_000);
    return () => {
      window.removeEventListener("online", retry);
      clearInterval(id);
    };
  }, [account, push]);

  const update = useCallback((fn: (s: KeelsonState) => KeelsonState) => setState((s) => fn(s)), []);
  const replace = useCallback((s: KeelsonState) => setState(s), []);

  const signedIn = useCallback(
    (a: Account) => {
      setAccount(a);
      pull();
    },
    [pull],
  );

  const signedOut = useCallback(() => {
    setAccount(null);
    setSync("local");
  }, []);

  return { state, ready, update, replace, account, setAccount, sync, signedIn, signedOut, syncNow: push };
}
