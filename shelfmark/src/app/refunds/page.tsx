// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { LegalPage } from "@/components/LegalPage";

export const metadata = {
  title: "Cancellation & Refund Policy",
  alternates: { canonical: "https://cypressbound.com/refunds.html" },
};

export default function RefundsPage() {
  return (
    <LegalPage
      title="Cancellation & Refund Policy"
      canonicalHref="https://cypressbound.com/refunds.html"
      canonicalLabel="cypressbound.com/refunds.html"
    >
      <p>This policy explains free trials, cancellation, and refunds for CypressBound subscriptions.</p>
      <h2>3.1 Free trial</h2>
      <p>New customers receive a 14-day free trial before the first charge. Cancel during the trial to avoid being charged. If you do not subscribe, the trial ends without a charge.</p>
      <h2>3.2 Cancel anytime</h2>
      <p>You may cancel at any time before your renewal date from your account settings or by emailing <a href="mailto:support@cypressbound.com">support@cypressbound.com</a>. Cancellation takes effect at the end of your current billing period, and you keep access until then.</p>
      <h2>3.3 Refunds</h2>
      <p>Fees for partial or completed billing periods are non-refundable, except where required by law, or where a documented service-level failure or billing error occurred, such as a duplicate charge or a charge after a confirmed cancellation. Approved refunds are issued to the original payment method.</p>
      <h2>3.4 Billing errors</h2>
      <p>Report suspected billing errors to <a href="mailto:support@cypressbound.com">support@cypressbound.com</a> within 60 days of the charge.</p>
    </LegalPage>
  );
}
