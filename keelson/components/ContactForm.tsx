"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/account";
import { contactTopics } from "@/lib/help";

export default function ContactForm({ page = "" }: { page?: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState(contactTopics[0]);
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);

  if (sent)
    return (
      <div className="hc-sent" role="status">
        <b>Thanks, your message is in.</b>
        <p>We reply by email, usually within two working days. Check your junk folder if you don&rsquo;t see it.</p>
      </div>
    );

  return (
    <form
      className="hc-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          await api("/api/contact", { method: "POST", body: { name, email, topic, message, website, page: page || location.pathname } });
          setSent(true);
        } catch (x) {
          setErr(x instanceof Error ? x.message : "Couldn’t send it. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="hc-form__scope">
        For the app, your account and billing. For questions about running your boat or what the rules require, see{" "}
        <Link href="/help/who-to-ask/">who to ask</Link>.
      </p>
      <div className="hc-form__row">
        <label className="field">
          <span>Your name</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </label>
        <label className="field">
          <span>Your email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
      </div>
      <label className="field">
        <span>What it&rsquo;s about</span>
        <select value={topic} onChange={(e) => setTopic(e.target.value)}>
          {contactTopics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Your message</span>
        <textarea rows={5} value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} placeholder="What happened, and what you expected. Which phone or computer helps too." />
      </label>
      <label className="hc-hp" aria-hidden="true">
        Leave this empty
        <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </label>
      {err && (
        <p className="hc-err" role="alert">
          {err}
        </p>
      )}
      <div>
        <button className="btn btn--ink" type="submit" disabled={busy || !email || message.trim().length < 10}>
          {busy ? "Sending…" : "Send message"}
        </button>
      </div>
    </form>
  );
}
