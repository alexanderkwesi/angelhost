"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
export default function ForgotPassword() {
  const [email,setEmail]=useState(""); const [message,setMessage]=useState(""); const [error,setError]=useState(""); const [busy,setBusy]=useState(false);
  async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");setMessage("");try{const r=await api<{message:string}>("/api/auth/forgot-password",{method:"POST",body:JSON.stringify({email})});setMessage(r.message);}catch(x){setError(x instanceof Error?x.message:"Unable to submit request.");}finally{setBusy(false);}}
  return <div className="page-wrap"><div className="form-layout"><div className="page-heading compact"><div><span className="badge">Account security</span><h1>Forgot password?</h1><p>Enter your account email and we’ll send reset instructions if an account exists.</p></div></div><form className="form-card" onSubmit={submit}><label>Email address<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} /></label><button className="cta" disabled={busy}>{busy?"Sending…":"Send reset link"}</button>{message&&<div className="form-message" role="status">{message}</div>}{error&&<div className="form-message" role="alert">{error}</div>}<Link className="back-link" href="/login">Back to sign in</Link></form></div></div>;
}
