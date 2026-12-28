import type { Metadata } from "next";
import "../../landing.css";
import "../help.css";
import { HelpMast } from "@/components/HelpParts";
import HelpInbox from "@/components/HelpInbox";

export const metadata: Metadata = {
  title: "Messages — Keelson",
  robots: { index: false, follow: false },
};

export default function InboxPage() {
  return (
    <>
      <HelpMast />
      <main className="wrap hc-page">
        <h1 className="hc-inbox__h1">Messages from the help centre</h1>
        <HelpInbox />
      </main>
    </>
  );
}
