"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/account";

interface Message {
  id: string;
  at: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  page: string;
  done: boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// The owner's inbox for the contact form. Only the account whose email is set
// as KEELSON_OWNER_EMAIL on the site can read it.
export default function HelpInbox() {
  const [items, setItems] = useState<Message[] | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied" | "error">("loading");
  const [show, setShow] = useState<"open" | "all">("open");

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Message[] }>("/api/contact");
      setItems(r.items);
      setState("ok");
    } catch (e) {
      setState(e instanceof ApiError && (e.status === 404 || e.status === 401) ? "denied" : "error");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (id: string, action: "done" | "delete", done = true) => {
    await api("/api/contact", { method: "POST", body: { action, id, done } });
    setItems((l) => (l ?? []).flatMap((m) => (m.id !== id ? [m] : action === "delete" ? [] : [{ ...m, done }])));
  };

  if (state === "loading") return <p className="muted">Loading…</p>;
  if (state === "denied")
    return (
      <div className="hc-still">
        <b>This page is for Keelson&rsquo;s owner.</b>
        <span>
          Sign in to the owner account in the <Link href="/app/#boat">app</Link> (Boat, then Account and reminders), then come back here.
        </span>
      </div>
    );
  if (state === "error") return <p className="hc-err">Couldn&rsquo;t load messages. Check your signal and reload.</p>;

  const list = (items ?? []).filter((m) => show === "all" || !m.done);
  const open = (items ?? []).filter((m) => !m.done).length;
  return (
    <>
      <div className="hc-inbox__bar" role="tablist">
        <button role="tab" aria-selected={show === "open"} className={show === "open" ? "btn btn--small btn--ink" : "btn btn--small"} onClick={() => setShow("open")}>
          To answer ({open})
        </button>
        <button role="tab" aria-selected={show === "all"} className={show === "all" ? "btn btn--small btn--ink" : "btn btn--small"} onClick={() => setShow("all")}>
          All ({items?.length ?? 0})
        </button>
      </div>
      {list.length === 0 && <p className="muted">Nothing to answer. Nice.</p>}
      <ul className="hc-inbox">
        {list.map((m) => (
          <li key={m.id} className={m.done ? "hc-msg hc-msg--done" : "hc-msg"}>
            <div className="hc-msg__head">
              <b>{m.topic}</b>
              <span className="muted small">{when(m.at)}</span>
            </div>
            <p className="small">
              {m.name || "(no name)"} &middot; <a href={`mailto:${m.email}?subject=${encodeURIComponent("Re: " + m.topic)}`}>{m.email}</a>
              {m.page ? <span className="muted"> &middot; from {m.page}</span> : null}
            </p>
            <p className="hc-msg__body">{m.message}</p>
            <div className="actions">
              <a className="btn btn--small btn--ink" href={`mailto:${m.email}?subject=${encodeURIComponent("Re: " + m.topic)}`}>
                Reply by email
              </a>
              <button className="btn btn--small" onClick={() => act(m.id, "done", !m.done)}>
                {m.done ? "Mark not done" : "Mark answered"}
              </button>
              <button className="btn btn--small btn--quiet" onClick={() => act(m.id, "delete")}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
