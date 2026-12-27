"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import Link from "next/link";
export default function Login() {
  const [create, setCreate] = useState(false), [email, setEmail] = useState(""), [password, setPassword] = useState(""), [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    try { await api(`/api/auth/${create ? "register" : "login"}`, { method: "POST", body: JSON.stringify({ email, password }) }); location.href = "/deployments"; }
    catch (err) { setError(err instanceof Error && typeof err.message === "string" ? err.message : "Check your email and password."); }
  }
  return <div className="page-wrap"><div className="form-layout"><h1>{create ? "Create your account" : "Sign in"}</h1>
    <form className="form-card" onSubmit={submit}>
      <label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Password (10 characters or more)<input type="password" required minLength={10} value={password} onChange={e => setPassword(e.target.value)} /></label>
      <button className="cta">{create ? "Create account" : "Sign in"}</button>
      <button type="button" className="pill" onClick={() => setCreate(!create)}>{create ? "I already have an account" : "Create an account"}</button>
      {!create && <Link className="back-link" href="/forgot-password">Forgot your password?</Link>}
      {error && <div className="form-message" role="alert">{error}</div>}
    </form></div></div>;
}
