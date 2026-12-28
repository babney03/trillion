"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { articles, blockText, categories } from "@/lib/help";

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1);
const STOP = new Set(["my", "i", "me", "we", "our", "get", "need", "the", "to", "my", "do", "how", "is", "an", "and", "of", "for", "on", "in", "it", "can", "what", "with", "it's", "does", "you", "your", "if", "at", "or", "be", "are"]);

const index = articles.map((a) => ({
  a,
  title: words(a.title),
  text: words([a.summary, a.keywords ?? "", ...a.body.map(blockText)].join(" ")),
}));

const stem = (t: string) => (t.length > 4 ? t.replace(/(ing|es|ed|s)$/, "") : t);
const has = (list: string[], t: string) => list.some((w) => w.startsWith(t));

// A small search: whole-word matches (start of a word), title matches count
// most, and most of the words searched for must appear.
export default function HelpSearch() {
  const [q, setQ] = useState("");
  const terms = useMemo(() => words(q.toLowerCase().replace(/\blog(ging)? ?in\b|\bsign(ing)? ?in\b/g, " login ")).filter((w) => !STOP.has(w)).map(stem), [q]);
  const hits = useMemo(() => {
    if (!terms.length) return [];
    const need = Math.max(1, Math.ceil(terms.length * 0.6));
    return index
      .map((d) => {
        let score = 0;
        let found = 0;
        for (const t of terms) {
          const inTitle = has(d.title, t);
          const inText = inTitle || has(d.text, t);
          if (inText) found++;
          score += inTitle ? 5 : inText ? 1 : 0;
        }
        return found >= need ? { a: d.a, score: score + found * 3 } : null;
      })
      .filter((x): x is { a: (typeof articles)[number]; score: number } => !!x)
      .sort((x, y) => y.score - x.score)
      .slice(0, 8);
  }, [terms]);

  return (
    <div className="hc-search">
      <label className="hc-search__box">
        <span className="sr">Search the help centre</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M15.5 15.5L21 21" stroke="currentColor" strokeWidth="2" />
        </svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: flares, crew sign-off, backup, Class 5…" autoComplete="off" />
      </label>
      {terms.length > 0 && (
        <div className="hc-results" role="region" aria-live="polite" aria-label="Search results">
          {hits.length ? (
            <ul>
              {hits.map(({ a }) => (
                <li key={a.slug}>
                  <Link href={`/help/${a.slug}/`}>
                    <b>{a.title}</b>
                    <span>
                      {categories.find((c) => c.key === a.cat)?.title} · {a.summary}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Nothing matches that. Try a different word, or <a href="#contact">send us a message</a>.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
