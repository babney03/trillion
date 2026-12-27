"use client";

// Keeps the list of crew sign-off links fresh and brings signed ones into
// Records. Runs only when signed in and not looking at the sample vessel.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, Account } from "./account";
import type { KeelsonState } from "./store";
import type { SyncStatus } from "./useKeelson";
import { SignoffItem, recordsFromSignoffs } from "./signoffs";
import { allClients, asState, eachClient } from "./clients";

export function useSignoffs(
  account: Account | null,
  sync: SyncStatus,
  state: KeelsonState,
  update: (fn: (s: KeelsonState) => KeelsonState) => void,
) {
  const [items, setItems] = useState<SignoffItem[]>([]);
  const latest = useRef(state);
  latest.current = state;
  // Wait for the first sync after sign-in, so a new record never lands on a
  // copy that is older than the one in the account.
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    if (!account) setSynced(false);
    else if (sync === "synced") setSynced(true);
  }, [account, sync]);
  const active = synced && !!account && !state.sample && state.vessels.length > 0;

  const refresh = useCallback(async () => {
    if (!active || !navigator.onLine) return;
    try {
      const res = await api<{ items: SignoffItem[] }>("/api/signoffs");
      setItems(res.items);
      // Signed links can belong to any client file, not only the open one.
      const fresh = allClients(latest.current).some((c) => recordsFromSignoffs(asState(latest.current, c.data), res.items).length);
      if (fresh)
        update((s) =>
          eachClient(s, (d) => {
            const add = recordsFromSignoffs(asState(s, d), res.items);
            return add.length ? { ...d, records: [...add, ...d.records] } : d;
          }),
        );
      const ack = res.items.filter((i) => i.status === "signed" && !i.imported).map((i) => i.id);
      if (ack.length) await api("/api/signoffs", { method: "POST", body: { action: "imported", ids: ack } });
    } catch {
      /* offline or signed out: try again later */
    }
  }, [active, update]);

  useEffect(() => {
    if (!active) {
      setItems([]);
      return;
    }
    refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    const id = setInterval(refresh, 90_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refresh);
      clearInterval(id);
    };
  }, [active, refresh]);

  return { items, setItems, refresh };
}
