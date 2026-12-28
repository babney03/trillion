import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import "../../landing.css";
import "../help.css";
import { articles, bySlug, categories } from "@/lib/help";
import { HelpMast, HelpFoot, Body, Related } from "@/components/HelpParts";

export const dynamicParams = false;

export function generateStaticParams() {
  return articles.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = bySlug((await params).slug);
  return a ? { title: `${a.title} — Keelson help`, description: a.summary } : {};
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = bySlug((await params).slug);
  if (!a) notFound();
  const cat = categories.find((c) => c.key === a.cat)!;
  const siblings = articles.filter((x) => x.cat === a.cat);
  return (
    <>
      <HelpMast />
      <main className="wrap hc-page">
        <nav className="hc-crumbs" aria-label="Breadcrumb">
          <Link href="/help/">Help centre</Link> <span aria-hidden="true">/</span> <span>{cat.title}</span>
        </nav>
        <div className="hc-layout">
          <article className="hc-article">
            <h1>{a.title}</h1>
            <p className="hc-summary">{a.summary}</p>
            <Body blocks={a.body} />
            <Related slugs={a.related} />
            <div className="hc-still">
              <b>Didn&rsquo;t answer your question?</b>
              <span>
                <Link href="/help/#contact">Send us a message</Link> about the app, your account or billing, or see{" "}
                <Link href="/help/who-to-ask/">who to ask</Link> about your boat.
              </span>
            </div>
          </article>
          <aside className="hc-side" aria-label={`More in ${cat.title}`}>
            <h2>{cat.title}</h2>
            <ul>
              {siblings.map((x) => (
                <li key={x.slug}>{x.slug === a.slug ? <b aria-current="page">{x.title}</b> : <Link href={`/help/${x.slug}/`}>{x.title}</Link>}</li>
              ))}
            </ul>
          </aside>
        </div>
      </main>
      <HelpFoot />
    </>
  );
}
