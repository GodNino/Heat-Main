import type { Metadata } from "next";
import { TERMS } from "@/lib/legal-text";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = {title: "Terms of use · HEAT"};
export default function Terms() {
  return <LegalPage title="HEAT Terms of Use" blocks={TERMS} other={{href: "/privacy", name: "Privacy policy"}} />;
}
