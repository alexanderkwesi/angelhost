import Link from "next/link";
import { Zap, Box, ShieldCheck, Settings, Rocket, BookOpen, ArrowRight } from "lucide-react";
const features = [
  [Zap, "Flexible Hosting Options", "Choose Dynamic Hosting, GitHub Pages and persistent SQLite database storage."],
  [Box, "Support for Modern Frameworks", "Deploy React, Next.js, Vue.js, Angular, Svelte and more."],
  [ShieldCheck, "Secure & Reliable", "Encrypted secrets, private accounts and role-based access."],
  [Settings, "Complete Control", "Manage deployments, domains, persistent SQLite databases, backups and redeployments."],
] as const;
const plans = [
  ["Free", "₦0", ["2 deployments", "GitHub Pages hosting"]],
  ["Phase 2", "₦9,000", ["10 deployments", "Dynamic and GitHub Pages hosting", "3 custom domains", "Encrypted environment variables"]],
  ["Phase 3", "₦14,000", ["Unlimited deployments and domains", "Everything in Phase 2", "Deployment history and logs", "One-click redeploy"]],
] as const;
export default function Home() {
  return <div className="home">
    <section className="lead">
      <div>
        <span className="badge"><i />Your All-in-One Hosting Platform</span>
        <h1>Deploy. Host. Grow.<br /><em>with Angel</em></h1>
        <p>A flexible platform to host your applications, from dynamic web apps to static sites, with Dynamic Hosting or GitHub Pages. Build, deploy and manage with ease.</p>
        <div className="row"><Link className="cta" href="/deployments/new"><Rocket size={18} />Create Deployment<ArrowRight size={18} /></Link><Link className="cta ghost" href="/docs"><BookOpen size={18} />View Documentation</Link></div>
      </div>
      <img src="/hero.png" alt="Angel dashboard on a laptop, with supported frameworks around it" />
    </section>
    <section className="cards">{features.map(([Icon, title, text]) => <article key={title}><span className="dot"><Icon size={30} /></span><h3>{title}</h3><p>{text}</p><Link href="/docs">Learn More <ArrowRight size={15} /></Link></article>)}</section>
    <section className="cards three" id="pricing">{plans.map(([name, price, items]) => <article key={name}><h3>{name}</h3><p><b className="price">{price}</b> / month</p><ul>{items.map(i => <li key={i}>{i}</li>)}</ul><Link href={name === "Free" ? "/login" : "/billing"}>{name === "Free" ? "Start free" : `Subscribe to ${name}`}</Link></article>)}</section>
    <section className="launch"><Rocket size={52} /><div><h2>Ready to Launch?</h2><p>Get started today and experience the power of Angel.</p></div><Link className="cta" href="/login">Start Now<ArrowRight size={18} /></Link></section>
  </div>;
}
