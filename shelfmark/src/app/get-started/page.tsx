// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { GetStartedForm } from "@/components/GetStartedForm";

export const metadata = {
  title: "Interested bookstore sign-up · CypressBound",
  description: "Tell CypressBound about your independent bookstore. Founder pricing is $49 a month or $499 a year.",
};

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function GetStartedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const plan = one(params.plan_interest);
  return (
    <GetStartedForm
      initial={{
        store_name: one(params.store_name).slice(0, 160),
        city_state: one(params.city_state).slice(0, 120),
        website_socials: one(params.website_socials).slice(0, 300),
        plan_interest: plan === "$499/yr" ? "$499/yr" : "$49/mo",
        notes: one(params.notes).slice(0, 2000),
        branding_services: one(params.branding_services) === "true",
      }}
    />
  );
}
