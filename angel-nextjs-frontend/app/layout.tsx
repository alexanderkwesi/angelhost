import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { SupportChat } from "@/components/support-chat";
import Link from "next/link";
export const metadata: Metadata = {
  title: "Angel — Hosting, made simple",
  description: "Deploy dynamic applications and static sites from one calm, powerful workspace."
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><div className="app-shell"><Sidebar /><main className="main-area">{children}<footer className="site-footer"><span>© {new Date().getFullYear()} Angel Hosting</span><div><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/contact">Contact support</Link></div></footer></main></div><SupportChat /></body></html>;
}