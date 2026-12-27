"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Sun, Moon, CircleUserRound } from "lucide-react";
import { api } from "@/lib/api";
export function Sidebar() {
  const path = usePathname();
  const [me, setMe] = useState<{ email: string; role: string } | null>(null);
  const [dark, setDark] = useState(false);
  useEffect(() => { api<any>("/api/auth/me").then(setMe).catch(() => setMe(null)); }, [path]);
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; }, [dark]);
  const links = [["/", "Home"], ["/deployments", "Deployments"], ['/console', "Console Center"], ['/zip_deployment','Zip Deployment'], ["/projects", "Projects"], ["/repositories", "Repositories"], ["/domains", "Domains"], ["/sqlite", "SQLite DBs"], ["/billing", "Billing"], ["/settings", "Settings"], ["/docs", "Docs"], ["/contact", "Contact"], ["/terms", "Terms"], ["/privacy", "Privacy"], ...(me?.role === "admin" ? [["/admin", "Admin"]] : [])];
  async function signOut() { await api("/api/auth/logout", { method: "POST" }); location.href = "/"; }
  return <header className="nav">
    <Link href="/" className="logo"><img src="/logo.png" alt="Angel" /></Link>
    <nav>{links.map(([href, label]) => <Link key={href} href={href} className={path === href ? "on" : ""}>{label}</Link>)}</nav>
    <button className="pill" onClick={() => setDark(!dark)} aria-label="Toggle dark mode">{dark ? <Moon size={18} /> : <Sun size={18} />}</button>
    {me ? <button className="pill" onClick={signOut} title={me.email}><CircleUserRound size={18} />Sign out</button>
      : <Link className="pill" href="/login"><CircleUserRound size={18} />Sign in</Link>}
  </header>;
}
