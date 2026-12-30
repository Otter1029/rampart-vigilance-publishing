// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { LegalPage } from "@/components/LegalPage";

export const metadata = {
  title: "Privacy Policy",
  alternates: { canonical: "https://cypressbound.com/privacy.html" },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      canonicalHref="https://cypressbound.com/privacy.html"
      canonicalLabel="cypressbound.com/privacy.html"
    >
      <p>This Privacy Policy explains how CypressBound handles personal information of website visitors, account holders, and authorized users.</p>
      <h2>2.1 Scope</h2>
      <p>This Privacy Policy explains how Rampart Vigilance Publishing LLC, doing business as CypressBound, handles personal information of website visitors, account holders, and authorized users of the CypressBound service.</p>
      <h2>2.2 Information we collect</h2>
      <p>Account information includes name, business name, email, phone, billing address, and login credentials stored in hashed form. Billing information is processed by Stripe. RVP LLC does not store raw card numbers. We receive limited billing details from Stripe, such as card brand, last digits, and payment status. We also keep storefront and account data you enter, including inventory, sales, staff, and customer records, plus usage and device data such as IP address, browser, device, log data, and cookies.</p>
      <h2>Employee photos and records</h2>
      <p>A store owner or manager may add a profile photo and a job title for a staff member. Only the store owner and managers can open employee records, such as onboarding papers, notes, certificates, and emergency contacts. Clerks cannot open those records, and the public store pages never show them.</p>
      <h2>2.3 How we use information</h2>
      <p>We use information to provide and support the service; process subscriptions and trials; send service, billing, and security notices; improve the service; prevent fraud and abuse; and comply with law.</p>
      <h2>2.4 Customer data of bookstore customers</h2>
      <p>For personal information that a bookstore enters about its own customers, the bookstore is generally the controller and CypressBound processes that data on its behalf, only to provide the service.</p>
      <h2>2.5 Sharing</h2>
      <p>We share information with service providers that help us operate, including Stripe and Square for payments, hosting, email delivery, and analytics, or when required by law. We do not sell personal data.</p>
      <h2>2.6 Privacy rights — TDPSA, CCPA, and general rights</h2>
      <p>Where applicable, Texas residents may request to confirm, access, correct, delete, or obtain a copy of their personal data, and opt out of targeted advertising, sale, or certain profiling under the TDPSA. Where applicable, California residents may have rights to know, access, correct, delete, and opt out of sale or sharing of personal information under the CCPA/CPRA, and not to be discriminated against for exercising those rights. We will honor applicable privacy rights under the laws of your state.</p>
      <p>To make a request, email <a href="mailto:support@cypressbound.com">support@cypressbound.com</a>. We will verify your identity and respond within the time required by law. You may appeal a denial by replying to our decision. If your request concerns data a bookstore holds about you as its customer, we may direct you to that bookstore.</p>
      <h2>2.7 Security, retention, and account deletion</h2>
      <p>We use reasonable administrative and technical safeguards. We retain information as long as needed to provide the service and meet legal, tax, and accounting obligations. When you delete your login, we remove or blank the personal login, its sessions, and its unused sign-in links. The shop keeps its inventory records unless the owner closes the store. After store closure, customer data follows the export and deletion terms in the Terms of Service.</p>
      <h2>2.8 Children</h2>
      <p>The service is for businesses and is not directed to children under 13.</p>
      <h2>2.9 Contact</h2>
      <p>CypressBound, a SaaS Division of Rampart Vigilance Publishing LLC · 610 Highway 39, Unit B, Ingram, TX 78025 · <a href="mailto:support@cypressbound.com">support@cypressbound.com</a> · (210) 452-5413</p>
    </LegalPage>
  );
}
