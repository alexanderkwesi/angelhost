"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
type Contact = {id:string;name:string;email:string;subject:string;message:string;status:string;created_at:string};
type User = { id: string; email: string; role: string; plan: string; active: boolean; expires_at: string | null };
export default function Admin() {
  const [users, setUsers] = useState<User[]>([]), [contacts,setContacts] = useState<Contact[]>([]), [error, setError] = useState(""), [find, setFind] = useState("");
  const [price, setPrice] = useState<Record<string, number>>({}), [orders, setOrders] = useState<any[]>([]);
  const loadOrders = () => api<any[]>("/api/admin/domain-orders").then(setOrders).catch(e => setError(e.message));
  const load = () => Promise.all([api<User[]>("/api/admin/users"),api<Contact[]>("/api/admin/contact-messages")]).then(([u,c])=>{setUsers(u);setContacts(c);}).catch(e => setError(e.message));
  useEffect(() => { load(); loadOrders(); api<any>("/api/payments/catalog").then(c => setPrice(Object.fromEntries(c.subscriptions.map((p: any) => [p.id, p.amount])))).catch(() => {}); }, []);
  const [pays, setPays] = useState<{ pending: any[]; unmatched: any[] }>({ pending: [], unmatched: [] });
  const loadPays = () => api<any>("/api/admin/payments").then(setPays).catch(e => setError(e.message));
  useEffect(() => { loadPays(); }, []);
  const confirmPay = (id: string) => confirm("Have you seen this money in your Flutterwave dashboard?") && api(`/api/admin/payments/${id}/confirm`, { method: "POST" }).then(() => { loadPays(); loadOrders(); load(); }).catch(e => setError(e.message));
  const mark = (id: string, status: string) => api(`/api/admin/domain-orders/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }).then(loadOrders).catch(e => setError(e.message));
  async function update(id: string, change: object) {
    setError("");
    try { await api(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(change) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  const paid = users.filter(u => u.active && u.role !== "admin" && u.plan !== "free");
  return <div className="page-wrap"><h1>Admin</h1>
    <p>{users.length} users, {paid.length} paid subscriptions, ₦{paid.reduce((n, u) => n + (price[u.plan] || 0), 0).toLocaleString()} per month in assigned plans</p>
    <p className="row"><Link className="cta" href="/deployments/new">New deployment</Link><Link className="cta ghost" href="/deployments">Deployments</Link><Link className="cta ghost" href="/domains">Domains</Link></p>
    {error && <div className="form-message" role="alert">{error}</div>}
    <input className="search" placeholder="Search by email" value={find} onChange={e => setFind(e.target.value)} />
    <div className="table-card"><div className="table-scroll"><table>
      <thead><tr><th>User</th><th>Role</th><th>Plan</th><th>Renews or ends</th><th>Access</th></tr></thead>
      <tbody>{users.filter(u => u.email.includes(find.toLowerCase())).map(u => <tr key={u.id}>
        <td>{u.email}</td>
        <td><select aria-label="Role" value={u.role} onChange={e => update(u.id, { role: e.target.value })}><option value="user">User</option><option value="admin">Admin</option></select></td>
        <td><select aria-label="Plan" value={u.plan} disabled={u.role === "admin"} onChange={e => update(u.id, { plan: e.target.value })}><option value="free">Free</option><option value="phase2">Phase 2</option><option value="phase3">Phase 3</option></select></td>
        <td>{u.expires_at ? new Date(u.expires_at).toLocaleDateString() : "No end date"}</td>
        <td><button className="pill" onClick={() => update(u.id, { active: !u.active })}>{u.active ? "Suspend" : "Restore"}</button></td>
      </tr>)}</tbody></table></div></div><h2 style={{marginTop:32}}>Awaiting payment ({pays.pending.length})</h2><div className="table-card">{pays.pending.map(p => <div key={p.id} style={{ padding: 12 }}><b>{p.product_id}</b> · {p.email} · {p.currency} {p.amount.toLocaleString()}{" "}<button className="pill" onClick={() => confirmPay(p.id)}>Confirm payment</button></div>)}{pays.unmatched.map(u => <div key={u.flutterwave_transaction_id} style={{ padding: 12 }}>Unmatched payment: {u.email} · {u.currency} {u.amount} · Flutterwave ID {u.flutterwave_transaction_id}</div>)}</div><h2 style={{marginTop:32}}>Domain orders ({orders.length})</h2><div className="table-card">{orders.map(o => <div key={o.id} style={{ padding: 12 }}><b>{o.domain_name}</b> · {o.email} · {o.currency} {o.amount.toLocaleString()} · {o.status}{" "}{o.status === "paid" && <button className="pill" onClick={() => mark(o.id, "registered")}>Mark registered</button>}{(o.status === "paid" || o.status === "needs_refund") && <button className="pill" onClick={() => mark(o.id, "refunded")}>Mark refunded</button>}</div>)}{!orders.length && <div className="empty-state">No domain orders yet.</div>}</div><h2 style={{marginTop:32}}>Contact requests ({contacts.length})</h2><div className="table-card"><div className="table-scroll"><table><thead><tr><th>Received</th><th>From</th><th>Subject</th><th>Message</th></tr></thead><tbody>{contacts.map(c=><tr key={c.id}><td>{new Date(c.created_at).toLocaleString()}</td><td><b>{c.name}</b><span className="cell-sub">{c.email}</span></td><td>{c.subject}</td><td>{c.message}</td></tr>)}</tbody></table>{contacts.length===0&&<div className="empty-state">No contact requests yet.</div>}</div></div></div>;
}
