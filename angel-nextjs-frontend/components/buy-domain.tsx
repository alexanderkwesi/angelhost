"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Catalog = { currency: string; extensions: { tld: string; amount: number }[] };
type Quote = { domain_name: string; amount: number; currency: string; availability: string };
type Order = { id: string; domain_name: string; amount: number; currency: string; status: string };
const label: Record<string, string> = { paid: "paid, awaiting registration", registered: "registered", needs_refund: "refund due", refunded: "refunded" };

export function BuyDomain() {
  const [catalog, setCatalog] = useState<Catalog | null>(null), [orders, setOrders] = useState<Order[]>([]);
  const [name, setName] = useState(""), [quote, setQuote] = useState<Quote | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Catalog>("/api/domains/catalog").then(setCatalog).catch(e => setNote(e.message));
    api<Order[]>("/api/domains/orders").then(setOrders).catch(() => {});
  }, []);
  async function run(task: () => Promise<void>) {
    setBusy(true); setNote("");
    try { await task(); } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  }
  const check = () => run(async () => setQuote(await api<Quote>(`/api/domains/check?name=${encodeURIComponent(name)}`)));
  const buy = () => run(async () => {
    const r = await api<{ checkout_url: string; email: string; amount: number; currency: string; free?: boolean }>("/api/domains/purchase", { method: "POST", body: JSON.stringify({ domain_name: quote!.domain_name }) });
    if (r.free) { setOrders(await api<Order[]>("/api/domains/orders")); setQuote(null); setNote("Order added at no charge. Register it with your registrar, then mark it registered on the Admin page."); return; }
    alert(`On the Flutterwave page, use this email: ${r.email}\nAmount: ${r.currency} ${r.amount.toLocaleString()}`);
    location.href = r.checkout_url;
  });
  return <section>
    <h2>Buy a domain</h2>
    {catalog && <p>{catalog.extensions.map(x => `${x.tld} ${catalog.currency} ${x.amount.toLocaleString()}`).join("  ·  ")} (per year)</p>}
    <form className="form-card" onSubmit={e => { e.preventDefault(); check(); }}>
      <label>Domain name<input required value={name} onChange={e => { setName(e.target.value); setQuote(null); }} placeholder="mybusiness.com.ng" /></label>
      <button className="btn btn-primary" disabled={busy}>Check price</button>
      {quote && <p><b>{quote.domain_name}</b>: {quote.currency} {quote.amount.toLocaleString()} per year · {quote.availability === "taken" ? "already taken" : quote.availability === "unknown" ? "could not check, try again" : "appears available (confirmed at registration)"}</p>}
      {quote?.availability === "likely_available" && <button type="button" className="cta" disabled={busy} onClick={buy}>Buy with Flutterwave</button>}
      {note && <div className="form-message">{note}</div>}
    </form>
    {orders.map(o => <div key={o.id} className="table-card" style={{ padding: 16 }}><b>{o.domain_name}</b> · {o.currency} {o.amount.toLocaleString()} · {label[o.status] || o.status}</div>)}
  </section>;
}
