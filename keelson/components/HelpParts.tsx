import Link from "next/link";
import Brand from "./Brand";
import { Block, articles, bySlug, categories } from "@/lib/help";

export function HelpMast() {
  return (
    <header className="mast">
      <div className="wrap mast__in">
        <Brand />
        <nav aria-label="Sections">
          <Link href="/help/">Help centre</Link>
          <Link href="/#pricing">Pricing</Link>
          <Link href="/help/#contact">Contact</Link>
        </nav>
        <Link className="btn btn--small" href="/app/">
          Open the app
        </Link>
      </div>
    </header>
  );
}

export function HelpFoot() {
  return (
    <footer className="foot">
      <div className="wrap foot__in">
        <p>Keelson is based out of Calgary, Alberta, and works with operators anywhere in Canada.</p>
        <p>Keelson is an independent product. It is not affiliated with or endorsed by Transport Canada. Content is general guidance, not legal advice.</p>
      </div>
    </footer>
  );
}

export function Body({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (typeof b === "string") return <p key={i}>{b}</p>;
        if ("steps" in b)
          return (
            <ol key={i} className="hc-steps">
              {b.steps.map((s, j) => (
                <li key={j}>{s}</li>
              ))}
            </ol>
          );
        if ("list" in b)
          return (
            <ul key={i} className="hc-list">
              {b.list.map((s, j) => (
                <li key={j}>{s}</li>
              ))}
            </ul>
          );
        return (
          <p key={i} className="hc-note">
            {b.note}
          </p>
        );
      })}
    </>
  );
}

export function Related({ slugs }: { slugs?: string[] }) {
  const list = (slugs ?? []).map(bySlug).filter(Boolean);
  if (!list.length) return null;
  return (
    <nav className="hc-related" aria-labelledby="rel-h">
      <h2 id="rel-h">Related</h2>
      <ul>
        {list.map((a) => (
          <li key={a!.slug}>
            <Link href={`/help/${a!.slug}/`}>{a!.title}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Categories() {
  return (
    <div className="hc-cats">
      {categories.map((c) => (
        <section key={c.key} className="hc-cat" aria-labelledby={`cat-${c.key}`}>
          <h2 id={`cat-${c.key}`}>{c.title}</h2>
          <p className="muted">{c.blurb}</p>
          <ul>
            {articles
              .filter((a) => a.cat === c.key)
              .map((a) => (
                <li key={a.slug}>
                  <Link href={`/help/${a.slug}/`}>{a.title}</Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
