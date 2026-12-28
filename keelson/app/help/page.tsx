import type { Metadata } from "next";
import Link from "next/link";
import "../landing.css";
import "./help.css";
import { HelpMast, HelpFoot, Categories } from "@/components/HelpParts";
import HelpSearch from "@/components/HelpSearch";
import ContactForm from "@/components/ContactForm";

export const metadata: Metadata = {
  title: "Help centre — Keelson",
  description: "How to draft, issue and keep your small vessel safety management system with Keelson: manuals, records, reminders, crew sign-off, inspections and accounts.",
};

const popular = [
  ["start-here", "Start here: your first 20 minutes"],
  ["what-the-rules-require", "What the SMS rules require"],
  ["crew-signoff", "Crew sign-off on their own phones"],
  ["inspection-pack", "Prepare an inspection pack"],
];

export default function HelpHome() {
  return (
    <>
      <HelpMast />
      <main>
        <section className="hc-hero">
          <div className="wrap">
            <p className="hc-kicker">Help centre</p>
            <h1>How can we help?</h1>
            <HelpSearch />
            <p className="hc-popular">
              Popular:{" "}
              {popular.map(([slug, title], i) => (
                <span key={slug}>
                  {i > 0 && " · "}
                  <Link href={`/help/${slug}/`}>{title}</Link>
                </span>
              ))}
            </p>
          </div>
        </section>

        <section className="sec hc-browse" aria-label="All articles">
          <div className="wrap">
            <Categories />
          </div>
        </section>

        <section className="sec" id="contact" aria-labelledby="contact-h">
          <div className="wrap hc-contact">
            <div>
              <h2 id="contact-h">Still stuck? Send us a message</h2>
              <p className="muted">We reply by email, usually within two working days.</p>
              <ul className="hc-who">
                <li>
                  <b>Running your boat, or checking your system:</b> an independent marine consultant.
                </li>
                <li>
                  <b>What the law requires of your vessel:</b>{" "}
                  <a href="https://tc.canada.ca/en/marine-transportation/vessel-inspection-certification/safety-management-systems-marine-sector">Transport Canada</a>.
                </li>
                <li>
                  <b>An emergency on the water:</b> VHF channel 16, or 911.
                </li>
              </ul>
            </div>
            <ContactForm page="/help/" />
          </div>
        </section>
      </main>
      <HelpFoot />
    </>
  );
}
