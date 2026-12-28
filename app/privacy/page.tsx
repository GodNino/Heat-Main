import type { Metadata } from "next";
import { PRIVACY } from "@/lib/legal-text";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = {title: "Privacy policy · HEAT"};
export default function Privacy() {
  return <LegalPage title="HEAT Privacy Policy" blocks={PRIVACY} other={{href: "/terms", name: "Terms of use"}} />;
}
