// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { LegalPage } from "@/components/LegalPage";

export const metadata = {
  title: "Terms of Service",
  alternates: { canonical: "https://cypressbound.com/terms.html" },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      canonicalHref="https://cypressbound.com/terms.html"
      canonicalLabel="cypressbound.com/terms.html"
    >
      <p>Please read these Terms of Service carefully. They explain how the CypressBound bookstore platform is provided, billed, and used.</p>
      <h2>1.1 Agreement</h2>
      <p>These Terms of Service are an agreement between Rampart Vigilance Publishing LLC, doing business as CypressBound, and the business or person that creates an account or uses the CypressBound service. By creating an account, starting a trial, or using the service, you agree to these Terms, the Privacy Policy, and the Cancellation &amp; Refund Policy.</p>
      <h2>1.2 The service</h2>
      <p>CypressBound is a business-to-business software-as-a-service platform for independent bookstores, provided over the internet on a subscription basis. Features may change over time. We will give reasonable notice of material changes that reduce core functionality.</p>
      <h2>1.3 Accounts</h2>
      <p>You must provide accurate account information and keep login credentials confidential. You are responsible for activity under your account. You must be at least 18 and authorized to bind the business you represent.</p>
      <h2>1.4 Free trial</h2>
      <p>New accounts may start a 14-day free trial. No charge is made during the trial unless you choose to subscribe. At the end of the trial, a paid subscription begins only if you choose to subscribe, and only as disclosed when you sign up. If you do not subscribe, the trial ends without a charge.</p>
      <h2>1.5 Subscriptions, billing, and automatic renewal</h2>
      <p>CypressBound Founder is $49/month or $499/year. Subscriptions are offered on a monthly or annual basis at the prices shown at checkout, plus applicable taxes.</p>
      <p>Your subscription automatically renews at the end of each monthly or annual billing period, and your payment method will be charged the then-current price, unless you cancel before the renewal date. We will give reasonable advance notice of price changes before they apply to a renewal. Payments are processed by Stripe.</p>
      <h2>1.6 Taxes</h2>
      <p>Applicable sales tax is added where required. Texas taxes certain data processing services, including some software-as-a-service, on 80% of the charge under 34 TAC § 3.308; amendments to that rule are scheduled to take effect January 11, 2027.</p>
      <h2>1.7 Acceptable use</h2>
      <p>You agree not to use the service for unlawful, fraudulent, or harmful purposes; upload malware; attempt to access other customers&apos; data or our systems without authorization; decompile, disassemble, or derive the source code of the service except as allowed by law; resell or sublicense the service without written permission; or interfere with the service&apos;s operation or security.</p>
      <h2>1.8 Customer data ownership</h2>
      <p>You retain all ownership rights in the data you and your staff enter into CypressBound, including inventory, customer, and sales records. You grant us a limited license to host, process, and display that data only to provide, secure, and support the service, and as described in the Privacy Policy. You are responsible for having the rights and notices needed to collect customer data from your own customers. On request after termination, we will make customer data available for export for 30 days, after which it may be deleted, except backups retained briefly or records we must keep by law.</p>
      <h2>1.9 Our intellectual property</h2>
      <p>The service, software, and CypressBound names and logos are owned by RVP LLC or its licensors. We grant you a limited, non-exclusive, non-transferable right to use the service during your subscription.</p>
      <h2>1.10 Suspension, termination, and account deletion</h2>
      <p>We may suspend or terminate access for material breach of these Terms, non-payment, or security risk, with notice where reasonable. You may cancel as described in the Cancellation &amp; Refund Policy. You may also delete your login or request account and store closure from account settings. Closing an account ends that login. Store records stay with the shop unless the owner closes the store.</p>
      <h2>1.11 Disclaimer</h2>
      <p>Except as expressly stated, the service is provided &quot;as is&quot; and &quot;as available.&quot; To the fullest extent permitted by law, we disclaim implied warranties of merchantability, fitness for a particular purpose, and non-infringement.</p>
      <h2>1.12 Limitation of liability</h2>
      <p>To the fullest extent permitted by Texas law, neither party is liable for indirect, incidental, special, consequential, or punitive damages, or lost profits. Our total liability arising out of the service is limited to the fees you paid for the service in the 12 months before the claim. Nothing limits liability that cannot be limited under law.</p>
      <h2>1.13 Indemnity</h2>
      <p>You will indemnify RVP LLC against third-party claims arising from your customer data or your unlawful use of the service.</p>
      <h2>1.14 Governing law and venue</h2>
      <p>These Terms are governed by the laws of the State of Texas, without regard to conflict-of-law rules. Disputes will be brought in the state or federal courts located in Kerr County, Texas.</p>
      <h2>1.15 Changes and contact</h2>
      <p>We may update these Terms by posting a revised version and, for material changes, notifying account holders by email. Questions: <a href="mailto:support@cypressbound.com">support@cypressbound.com</a> · (210) 452-5413.</p>
    </LegalPage>
  );
}
