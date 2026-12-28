// The public /terms and /privacy pages. They don't exist (404) until the texts are ready: see lib/legal.ts.
import { notFound } from "next/navigation";
import { EFFECTIVE, LEGAL_LIVE, LEGAL_READY, fill } from "@/lib/legal";
import type { LegalBlock } from "@/lib/legal-text";
import { HeatLogo } from "./heat-logo";

function Words({text}: {text: string}) {
  return <>{fill(text).split("**").map((part, i) => i % 2 ? <b key={i}>{part}</b> : part)}</>;
}

export function LegalPage({title, blocks, other}: {title: string; blocks: readonly LegalBlock[]; other: {href: string; name: string}}) {
  if (!LEGAL_LIVE) notFound();
  return <div className="site">
    <header className="site-nav"><div className="site-wrap site-nav-inner"><a href="/" className="site-logo" aria-label="HEAT home"><HeatLogo /></a></div></header>
    <main className="site-wrap legal" data-no-translate lang="en">
      {!LEGAL_READY && <p className="legal-draft" role="note">Draft. Not in effect until a lawyer has reviewed it.</p>}
      <h1>{title}</h1>
      <p className="legal-date">Effective {EFFECTIVE}</p>
      {blocks.map((block, i) => "h" in block ? <h2 key={i}>{block.h}</h2>
        : "p" in block ? <p key={i}><Words text={block.p} /></p>
        : "list" in block ? <ul key={i}>{block.list.map((line, k) => <li key={k}><Words text={line} /></li>)}</ul>
        : <div key={i} className="legal-table" tabIndex={0} role="region" aria-label={block.table[0].join(", ")}><table>
            <thead><tr>{block.table[0].map((cell, k) => <th key={k} scope="col">{cell}</th>)}</tr></thead>
            <tbody>{block.table.slice(1).map((row, k) => <tr key={k}>{row.map((cell, n) => <td key={n}><Words text={cell} /></td>)}</tr>)}</tbody>
          </table></div>)}
      <p className="legal-other"><a href={other.href}>{other.name}</a></p>
    </main>
  </div>;
}
