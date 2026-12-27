import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
export default function PaymentReturn() {
  return <div className="page-wrap"><div className="empty-panel" style={{ margin: "90px auto", maxWidth: 650 }}>
    <CheckCircle2 size={42} /><h2>Payment submitted</h2>
    <p>Your purchase activates once Flutterwave confirms the payment. Check its status on the Billing page.</p>
    <Link className="cta" href="/billing">Go to billing</Link>
  </div></div>;
}
