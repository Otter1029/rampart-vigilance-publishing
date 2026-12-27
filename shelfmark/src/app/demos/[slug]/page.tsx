// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { notFound } from "next/navigation";
import { DemoStorefront } from "@/components/DemoStorefront";
import { DEMO_STORES, demoStoreByKey } from "@/lib/demo-storefronts";

export function generateStaticParams() {
  return DEMO_STORES.map((store) => ({ slug: store.key }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = demoStoreByKey(slug);
  return {
    title: store ? `${store.name} · Notional CypressBound Demo` : "Notional CypressBound Demo",
    description: store?.tagline ?? "A fictional bookstore built to illustrate what CypressBound can do.",
  };
}

export default async function DemoStorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = demoStoreByKey(slug);
  if (!store) notFound();
  return <DemoStorefront store={store} />;
}
