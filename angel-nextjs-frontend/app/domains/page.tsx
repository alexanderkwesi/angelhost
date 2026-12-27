"use client";

import { BuyDomain } from "@/components/buy-domain";

export default function Domains() {
  return (
    <main className="page-wrap domains-page">
      <style jsx>{`
        .domains-page { max-width: 1120px; margin: 0 auto; padding-bottom: 48px; }
        .domains-intro { color: var(--muted, #64748b); font-size: 1rem; line-height: 1.65; max-width: 760px; }
      `}</style>

      <h1>Domains</h1>
      <p className="domains-intro">Buy a new domain and register it through Angel Hosting.</p>

      <BuyDomain />
    </main>
  );
}