import type { Metadata } from "next";
import "../app.css";
import CrewSign from "@/components/CrewSign";

export const metadata: Metadata = {
  title: "Safety sign-off — Keelson",
  robots: { index: false, follow: false },
};

export default function SignPage() {
  return <CrewSign />;
}
