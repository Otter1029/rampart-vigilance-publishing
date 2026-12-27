// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { LegalPage } from "@/components/LegalPage";

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>Rampart Vigilance Publishing LLC, a Texas limited liability company, runs CypressBound. This notice explains what we keep and why.</p>
      <h2>What we keep</h2>
      <p>We keep the name, email, and password hash for a staff login. We keep store records the shop enters, such as inventory, sales, customer names the store chooses to save, and messages the store sends. We also keep sign-in times and security logs needed to protect the account.</p>
      <h2>Employee photos and records</h2>
      <p>A store owner or manager may add a profile photo and a job title for a staff member. Only the store owner and managers can open employee records, such as onboarding papers, notes, certificates, and emergency contacts. Clerks cannot open those records, and the public store pages never show them.</p>
      <h2>Why we keep it</h2>
      <p>We use this information to run the store account, send the sign-in or reset email the store asked for, take a founder payment when billing is set up, and stop abuse.</p>
      <h2>Who helps us run the service</h2>
      <p>When the store connects them, payment and email providers such as Stripe, Square, Clover, and the store email sender process only what that job needs. We do not sell store or customer lists.</p>
      <h2>How long we keep it</h2>
      <p>Store records stay while the store is open. When you delete your login, we remove or blank the personal login, its sessions, and its unused sign-in links. The shop keeps its inventory records unless the owner closes the store.</p>
      <h2>Your choices</h2>
      <p>Ask the store owner to correct a customer record. Staff can delete their own login from store settings. A sole owner can request store closure from the account deletion page.</p>
      <h2>Contact</h2>
      <p>Privacy questions: <a href="mailto:info@cypressbound.com">info@cypressbound.com</a>.</p>
      <p>Rampart Vigilance Publishing LLC · CypressBound</p>
    </LegalPage>
  );
}
