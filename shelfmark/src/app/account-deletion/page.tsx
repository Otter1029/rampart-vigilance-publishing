// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { StoreClosureForm } from "@/components/StoreClosureForm";
import { LegalLinks } from "@/components/LegalLinks";

export default function AccountDeletionPage() {
  return (
    <main className="legal-main" style={{ maxWidth: 720, margin: "40px auto", padding: 24 }}>
      <h1>Delete a CypressBound account</h1>
      <p>Sign in to CypressBound, open Store settings, and choose Delete my account. Deletion happens right away. The store keeps its inventory records. Your login, sessions, and unused sign-in links are removed.</p>
      <p>If you are the only owner of an open store, assign another owner or close the store first. Then delete the login.</p>
      <StoreClosureForm />
      <p>Questions: <a href="mailto:info@cypressbound.com">info@cypressbound.com</a></p>
      <p>Rampart Vigilance Publishing LLC · CypressBound</p>
      <LegalLinks />
    </main>
  );
}
