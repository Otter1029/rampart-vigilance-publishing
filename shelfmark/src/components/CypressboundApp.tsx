// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CameraScan } from "./CameraScan";
import { BRAND } from "@/lib/brand";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { storeVisualBranding } from "@/lib/store-branding";
import { InboxScreen } from "./m2/InboxScreen";
import { CustomerDrawer } from "./m2/CustomerDrawer";
import { ChatPreviewScreen } from "./m2/ChatPreviewScreen";
import { FundraiserCounterStrip, FundraiserScreen } from "./m2/FundraiserScreen";
import { FloorScanPanel } from "./m3/floor/FloorScanPanel";
import { SquareSyncWizard } from "./m3/SquareSyncWizard";
import { FirstShiftChecklistCard, type ChecklistState } from "./m3/onboarding/FirstShiftChecklistCard";
import { KerriCounterCheatSheet } from "./m3/onboarding/KerriCounterCheatSheet";
import { GuidedStoreSetup } from "./m3/onboarding/GuidedStoreSetup";
import { MobileBottomNav } from "./m3/nav/MobileBottomNav";
import { NudgesPanel } from "./m3/NudgesPanel";
import { estimateOnlineNet } from "@/lib/buyback";
import { QuickLaunchDrawer } from "./m5/QuickLaunchDrawer";
import { WebsiteSocialsCard } from "./m5/WebsiteSocialsCard";
import { EmbedStudioScreen } from "./m5/EmbedStudioScreen";
import { ShareStudioScreen } from "./m5/ShareStudioScreen";
import { BrandingSettingsCard } from "./m6/BrandingSettingsCard";
import { StoreProfileCard } from "./StoreProfileCard";
import { IntegrationsCutoverCard } from "./m7/IntegrationsCutoverCard";
import { CatalogImportExportCard } from "./m7/CatalogImportExportCard";
import { BarcodeLabelCard } from "./m7/BarcodeLabelCard";
import { InsightsReorderScreen } from "./m8/InsightsReorderScreen";
import { OnboardingWizard } from "./m9/OnboardingWizard";
import { PendingInvitesCard, type PendingInvite } from "./PendingInvitesCard";
import { StaffManagementCard } from "./StaffManagementCard";
import { storeWebAddressFromName } from "@/lib/store-web-address";
import { PlanBillingScreen } from "./m9/PlanBillingScreen";
import { MultiLocationScreen } from "./m10/MultiLocationScreen";
import { AccountingExportScreen } from "./m11/AccountingExportScreen";
import { CounterCheckout } from "./m11/CounterCheckout";
import { PaymentsSettingsCard } from "./m11/PaymentsSettingsCard";
import { ClerkSwitchModal } from "./m12/ClerkSwitchModal";
import { MobileHardwareSettingsCard } from "./m12/MobileHardwareSettingsCard";
import { SupportTicketModal } from "./support/SupportTicketModal";
import { SupportTicketsScreen } from "./support/SupportTicketsScreen";
import { WholesaleReceivingPanel } from "./orders/WholesaleReceivingPanel";
import { SpecialOrdersPanel } from "./orders/SpecialOrdersPanel";
import { PartnerLinksCard } from "./m13/PartnerLinksCard";
import { purchaseOrderStatusLabel } from "@/lib/order-labels";
import { NewsletterScreen } from "./newsletter/NewsletterScreen";
import { applyBrandVars } from "@/lib/apply-brand";
import { NON_BOOK_BARCODE_MESSAGE, TITLE_NOT_FOUND, tradeInLineBlocked, tradeInScanDecision } from "@/lib/trade-in-scan";
import type { ShareKind } from "@/lib/social-share";

type Screen = "floor" | "trade" | "sell" | "orders" | "inbox" | "fundraiser" | "chat" | "embeds" | "share" | "insights" | "billing" | "settings" | "support" | "newsletter";

type Store = {
  id: string;
  slug: string;
  display_name: string;
  address: string;
  timezone?: string;
  square_location_name: string;
  square_location_id: string | null;
  tax_rate_bps: number;
  square_tax_name?: string;
};

type Item = {
  id: string;
  sku: string;
  title: string;
  author: string | null;
  isbn_13: string | null;
  upc: string | null;
  item_type: string;
  condition_grade: string | null;
  qty_on_hand: number;
  reorder_point: number | null;
  retail_price_cents: number | null;
  cost_cents: number | null;
  shelf_section: string | null;
  shelf_bin: string | null;
  online_eligible: boolean;
  is_sample: boolean;
  square_variation_id: string | null;
  cover_url: string | null;
};

type Bootstrap = {
  viewer: { name: string; simulated: boolean; stage: string };
  role: string;
  store: Store;
  stores: Store[];
  stats: { titles: number; units: number; retailCents: number; online: number; samples: number; delist: number };
  square: { connected: boolean; locationId: string | null; locationName: string; tokenHint: string | null; environment?: string };
  branding: null | {
    display_name: string;
    tagline: string | null;
    primary_hex: string;
    accent_hex: string;
    surface_hex: string;
    ink_hex: string;
    white_label_tier: "STANDARD" | "PRO";
    hide_powered_by: boolean;
    receipt_footer: string | null;
    logo_url: string | null;
    show_powered_by: boolean;
  };
};

type Lookup = {
  normalized: { lookup: string; isbn13: string | null; kind: string };
  local: Item[];
  metadata: null | {
    title: string;
    author: string | null;
    publisher: string | null;
    publication_year: number | null;
    binding: string | null;
    cover_url: string | null;
    category: string | null;
    list_price_cents: number | null;
    metadata_source: string;
  };
  metadataNote?: string | null;
  onHand: number;
  wishlists: Array<{ request_id: string; customer_name: string; preferred_contact: string; title: string }>;
  suggestedCategory: string;
  recent: Array<{ code: string; title: string | null; result: string; created_at: string }>;
};

type TradeLine = {
  code: string;
  isbn_13: string;
  title: string;
  author: string;
  publisher: string;
  publication_year: number | null;
  binding: string;
  cover_url: string;
  metadata_source: string;
  list_cents: number;
  list_price_assumed: boolean;
  title_missing?: boolean;
  comp_note?: string;
  condition_grade: string;
  buyback_category: string;
  accepted: boolean;
  onHand: number;
  creditCents: number;
  cashCents: number;
  shelfPriceCents: number;
  stickerLabel: string;
  note: string;
  wishlists: Array<{ request_id: string; customer_name: string; preferred_contact: string }>;
  comp_source?: string;
  comp_price_cents?: number;
};

type Receipt = {
  buybackNumber: string;
  seller: string;
  payout: string;
  creditCents: number;
  cashCents: number;
  acceptedCount: number;
  lines: Array<{ title: string; creditCents: number; cashCents: number; accepted: boolean }>;
};

const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

const SCREEN_PATH: Partial<Record<Screen, string>> = {
  inbox: "/inbox",
  fundraiser: "/fundraiser",
  chat: "/chat",
};

function pathForScreen(id: Screen): string {
  return SCREEN_PATH[id] ?? "/";
}

function screenFromPath(pathname: string): Screen | null {
  if (pathname === "/inbox") return "inbox";
  if (pathname === "/fundraiser") return "fundraiser";
  if (pathname === "/chat") return "chat";
  if (pathname === "/") return "floor";
  return null;
}

const REQUEST_LABEL: Record<string, string> = {
  NEW_REQUEST: "New request",
  QUEUED_FOR_WEEKLY_ORDER: "Queued for order",
  ORDERED: "Ordered",
  ARRIVED_HOLD_SHELF: "On hold shelf",
  NOTIFIED: "Notified",
  PICKED_UP: "Picked up",
  EXPIRED_SHELVED: "Expired, shelved",
  CANCELED: "Canceled",
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    onboarding?: boolean;
    flagshipOpen?: boolean;
    canClaimFlagship?: boolean;
    viewerEmail?: string;
    viewerName?: string;
    needsSignIn?: boolean;
    pendingInvites?: boolean;
    invites?: PendingInvite[];
  };
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`) as Error & {
      status?: number;
      onboarding?: boolean;
      flagshipOpen?: boolean;
      canClaimFlagship?: boolean;
      viewerEmail?: string;
      viewerName?: string;
      needsSignIn?: boolean;
      pendingInvites?: boolean;
      invites?: PendingInvite[];
    };
    error.status = response.status;
    error.onboarding = data.onboarding;
    error.flagshipOpen = data.flagshipOpen;
    error.canClaimFlagship = data.canClaimFlagship;
    error.viewerEmail = data.viewerEmail;
    error.viewerName = data.viewerName;
    error.needsSignIn = data.needsSignIn || response.status === 401;
    error.pendingInvites = data.pendingInvites;
    error.invites = data.invites;
    throw error;
  }
  return data;
}

export function CypressboundApp({ initialScreen = "floor" }: { initialScreen?: Screen }) {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [inboxCount, setInboxCount] = useState(0);
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [storeSlug, setStoreSlug] = useState("");
  const [onboarding, setOnboarding] = useState<{
    flagshipOpen: boolean;
    canClaimFlagship: boolean;
    viewerEmail: string;
    viewerName: string;
  } | null>(null);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [signedOut, setSignedOut] = useState(false);
  const [setupBanner, setSetupBanner] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const [checklist, setChecklist] = useState<ChecklistState>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [offlineBanner, setOfflineBanner] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [clerkSwitchOpen, setClerkSwitchOpen] = useState(false);
  const [counterClerk, setCounterClerk] = useState("");
  const [sharePreset, setSharePreset] = useState<{ kind: ShareKind; item?: { id: string; title: string; author: string | null } } | null>(null);
  const [labelItem, setLabelItem] = useState<{ sku: string; isbn_13: string | null; title: string; condition_grade: string | null; shelf_bin: string | null; retail_price_cents: number | null } | null>(null);
  const [labelTick, setLabelTick] = useState(0);
  const [floorNotice, setFloorNotice] = useState("");
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportToast, setSupportToast] = useState("");
  const [supportTick, setSupportTick] = useState(0);

  const reload = useCallback(async (slug?: string) => {
    const query = slug || storeSlug ? `?store=${encodeURIComponent(slug || storeSlug)}` : "";
    try {
      const data = await api<Bootstrap>(`/api/bootstrap${query}`);
      setBoot(data);
      setStoreSlug(data.store.slug);
      setOnboarding(null);
      setSignedOut(false);
      setError("");
      const pending = await csrfFetch("/api/staff/pending").then(async (response) => {
        const body = await response.json().catch(() => ({})) as { invites?: PendingInvite[] };
        return response.ok ? body.invites ?? [] : [];
      }).catch(() => [] as PendingInvite[]);
      setPendingInvites(pending);
    } catch (err) {
      const failure = err as Error & {
        status?: number;
        onboarding?: boolean;
        flagshipOpen?: boolean;
        canClaimFlagship?: boolean;
        viewerEmail?: string;
        viewerName?: string;
        needsSignIn?: boolean;
        pendingInvites?: boolean;
        invites?: PendingInvite[];
      };
      if (failure.status === 401 || failure.needsSignIn) {
        setSignedOut(true);
        setOnboarding(null);
        setBoot(null);
        setError("");
        return;
      }
      if (failure.pendingInvites) {
        setSignedOut(false);
        setOnboarding(null);
        setBoot(null);
        setPendingInvites(failure.invites ?? []);
        setError("");
        return;
      }
      if (failure.onboarding) {
        const viewerEmail = (failure.viewerEmail ?? "").trim();
        if (!viewerEmail) {
          setSignedOut(true);
          setOnboarding(null);
          setBoot(null);
          setError("");
          return;
        }
        setSignedOut(false);
        setOnboarding({
          flagshipOpen: Boolean(failure.flagshipOpen),
          canClaimFlagship: Boolean(failure.canClaimFlagship),
          viewerEmail,
          viewerName: (failure.viewerName ?? "").trim(),
        });
        setBoot(null);
        setError("");
        return;
      }
      throw err;
    }
  }, [storeSlug]);

  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    reloadRef.current().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load the store."));
  }, []);

  useEffect(() => {
    if (!boot?.branding) return;
    applyBrandVars({
      primary: boot.branding.primary_hex,
      accent: boot.branding.accent_hex,
      surface: boot.branding.surface_hex,
      ink: boot.branding.ink_hex,
    });
  }, [boot?.branding]);

  useEffect(() => {
    setOfflineBanner(!navigator.onLine);
    const onOnline = () => setOfflineBanner(false);
    const onOffline = () => setOfflineBanner(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const storeQuery = boot ? `store=${encodeURIComponent(boot.store.slug)}` : "";
  const quickStartStore = useRef<string | null>(null);
  const bootRef = useRef(boot);
  bootRef.current = boot;
  const checklistRef = useRef(checklist);
  checklistRef.current = checklist;
  const checklistOpenRef = useRef(checklistOpen);
  checklistOpenRef.current = checklistOpen;
  const storeQueryRef = useRef(storeQuery);
  storeQueryRef.current = storeQuery;

  useEffect(() => {
    const storeId = boot?.store.id;
    if (!storeId || quickStartStore.current === storeId) return;
    quickStartStore.current = storeId;
    api<{ checklist: ChecklistState; dismissed: boolean; onboarding_completed_at: string | null; role: string }>(`/api/quick-start?${storeQueryRef.current}`)
      .then((data) => {
        setChecklist(data.checklist ?? {});
        setChecklistOpen(false);
        setSetupOpen(data.role === "OWNER" && !data.onboarding_completed_at);
      })
      .catch(() => setChecklistOpen(window.localStorage.getItem("cypressbound-checklist-dismissed") !== "1"));
    if (boot?.role === "OWNER") {
      api<{ finished: boolean; savedForLater: boolean }>(`/api/setup?${storeQueryRef.current}`)
        .then((data) => setSetupBanner(!data.finished))
        .catch(() => setSetupBanner(false));
    }
  }, [boot?.store.id, boot?.role]);

  const markChecklist = useCallback((patch: ChecklistState) => {
    const current = checklistRef.current;
    const unchanged = (Object.keys(patch) as Array<keyof ChecklistState>).every((key) => current[key] === patch[key]);
    if (unchanged) return;
    const next = { ...current, ...patch };
    checklistRef.current = next;
    setChecklist(next);
    if (!bootRef.current) return;
    void api(`/api/quick-start?${storeQueryRef.current}`, { method: "POST", body: JSON.stringify({ checklist: next, dismissed: !checklistOpenRef.current }) });
  }, []);
  const markFloorScan = useCallback(() => markChecklist({ floor_scan: true }), [markChecklist]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCustomerOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const next = screenFromPath(window.location.pathname);
      if (next) setScreen(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openScreen = (id: Screen) => {
    setScreen(id);
    setError("");
    const next = pathForScreen(id);
    if (window.location.pathname !== next) window.history.pushState({ screen: id }, "", next);
  };

  useEffect(() => {
    if (!boot) return;
    csrfFetch(`/api/inquiries?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { openCount?: number }) => setInboxCount(data.openCount ?? 0))
      .catch(() => undefined);
  }, [boot, storeQuery, screen]);

  if (signedOut) {
    if (typeof window !== "undefined") window.location.replace("/");
    return (
      <div className="shell gate-shell">
        <main className="gate-main"><p className="muted">Opening the front door…</p></main>
      </div>
    );
  }

  if (!boot && !onboarding && !error) {
    return (
      <div className="shell gate-shell">
        <header className="topbar">
          <div className="brand">
            <CypressBoundLogo variant="light" showWordmark />
            <span>Opening your bookstore account…</span>
          </div>
        </header>
        <main className="gate-main"><p className="muted">Checking sign-in…</p></main>
      </div>
    );
  }

  if (!boot && pendingInvites.length > 0) {
    return (
      <div className="shell gate-shell">
        <header className="topbar">
          <div className="brand">
            <CypressBoundLogo variant="light" showWordmark />
            <span>Accept a store invite</span>
          </div>
        </header>
        <main className="gate-main">
          <PendingInvitesCard invites={pendingInvites} onAccepted={() => reload()} onError={setError} />
          {error ? <p className="banner" role="alert">{error}</p> : null}
        </main>
      </div>
    );
  }

  if (onboarding) {
    return (
      <OnboardingWizard
        flagshipOpen={onboarding.flagshipOpen}
        canClaimFlagship={onboarding.canClaimFlagship}
        viewerEmail={onboarding.viewerEmail}
        viewerName={onboarding.viewerName}
        onDone={() => reload()}
      />
    );
  }

  return (
    <div className="shell">
      {pendingInvites.length > 0 ? (
        <PendingInvitesCard invites={pendingInvites} onAccepted={() => reload()} onError={setError} />
      ) : null}
      <header className="topbar">
        <div className="brand">
          <span className="brand-lockup">
            <CypressBoundLogo variant="light" showWordmark />
            {boot ? (() => {
              const visual = storeVisualBranding(boot.store.slug, { uploadedLogoUrl: boot.branding?.logo_url });
              const badge = boot.branding?.logo_url || (visual.monogram ? null : visual.logoLightUrl);
              return badge ? (
                // Store logo bytes are served with a locked-down content policy.
                // eslint-disable-next-line @next/next/no-img-element
                <img className="store-logo store-logo-badge" src={badge} alt={boot.store.display_name} referrerPolicy="no-referrer" />
              ) : null;
            })() : null}
          </span>
          <span>{boot ? `${boot.branding?.display_name || boot.store.display_name} · ${boot.store.address}` : "Loading flagship store…"}</span>
        </div>
        <div className="topbar-actions">
          <div className="viewer-meta">{boot?.viewer.name ?? ""}{boot?.viewer.simulated ? " · local preview" : ""}{counterClerk ? ` · clerk ${counterClerk}` : ""}</div>
          <div className="muted viewer-meta" style={{ color: "#d5e4db" }}>{boot ? `${boot.role.replaceAll("_", " ")} · Square ${boot.square.connected ? "connected" : "CSV ready"}` : ""}</div>
          <button className="btn customers-pin" type="button" onClick={() => {
            if (!boot) return;
            api<{ clerks: unknown[] }>(`/api/v1/staff/pins/verify?${storeQuery}`)
              .then((data) => {
                if (!data.clerks.length) {
                  setError("Add a staff PIN in Settings -> Mobile & Counter Hardware first.");
                  return;
                }
                setClerkSwitchOpen(true);
              })
              .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load staff PINs."));
          }}>Switch clerk</button>
          <button className="btn customers-pin" type="button" onClick={() => setCustomerOpen(true)}>Customers</button>
          <button className="btn customers-pin" type="button" onClick={() => setLinksOpen(true)}>Links</button>
          <button className="btn" type="button" onClick={() => {
            void csrfFetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(() => {
              window.location.assign("/");
            }).catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not sign out."));
          }}>Sign out</button>
          {boot?.viewer.simulated ? <span className="sandbox-pill">SANDBOX</span> : null}
          <button className="btn" type="button" onClick={() => {
            if (screen === "floor") {
              setQuickStartOpen((value) => !value);
              setChecklistOpen(true);
              setSheetOpen(false);
              return;
            }
            setChecklistOpen(true);
            setSheetOpen(true);
          }}>? Quick Start</button>
          {boot && boot.stores.length > 1 ? (
            <select className="store-select" value={boot.store.slug} onChange={(event) => { setStoreSlug(event.target.value); void reload(event.target.value); }}>
              {boot.stores.map((store) => {
                const duplicate = boot.stores.filter((row) => row.display_name === store.display_name).length > 1;
                return <option key={store.slug} value={store.slug}>{duplicate ? `${store.display_name} · ${store.slug}` : store.display_name}</option>;
              })}
            </select>
          ) : null}
        </div>
      </header>
      {setupBanner ? (
        <p className="banner match setup-banner" role="status">
          Welcome back. Store setup is still open. <a href="/setup">Continue setup</a>
        </p>
      ) : null}
      <nav className="nav">
        {([
          ["floor", "Floor inventory"],
          ["trade", "Trade-in desk"],
          ["sell", "Sell & sync"],
          ["orders", "Orders & requests"],
          ["insights", "Insights & Reorder"],
          ["billing", "Plan & Billing"],
          ["inbox", inboxCount ? `Inbox (${inboxCount})` : "Inbox"],
          ["fundraiser", "Fundraiser"],
          ["chat", "Storefront chat"],
          ["embeds", "Embeds"],
          ["share", "Share"],
          ["settings", "Store settings"],
          ["newsletter", "Newsletter"],
          ["support", "Support Tickets"],
        ] as Array<[Screen, string]>).map(([id, label]) => (
          <button key={id} className={screen === id ? "active" : ""} type="button" onClick={() => openScreen(id)}>{label}</button>
        ))}
      </nav>
      <main>
        {error ? <div className="banner">{error}</div> : null}
        {supportToast ? <div className="banner match" role="status">{supportToast}</div> : null}
        {boot?.viewer.stage === "preview" ? <div className="banner">Preview is read-only. Open the published app to save scans, trade-ins, and orders.</div> : null}
        {offlineBanner ? <div className="banner">Offline — showing last saved data. Scans queue on this device and sync automatically when signal returns.</div> : null}
        {boot && screen === "floor" && quickStartOpen && setupOpen ? (
          <GuidedStoreSetup
            storeName={boot.store.display_name}
            address={boot.store.address}
            samples={boot.stats.samples}
            onSkip={() => {
              void api(`/api/quick-start?${storeQuery}`, { method: "POST", body: JSON.stringify({ checklist, complete: true }) });
              setSetupOpen(false);
            }}
            onDone={() => {
              void api(`/api/quick-start?${storeQuery}`, { method: "POST", body: JSON.stringify({ checklist, complete: true }) });
              setSetupOpen(false);
            }}
            onToggleSamples={(enabled) => {
              api(`/api/sample?${storeQuery}`, { method: "POST", body: JSON.stringify({ enabled }) }).then(() => reload()).catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not update sample data."));
            }}
          />
        ) : null}
        {boot && screen === "floor" && quickStartOpen && checklistOpen ? (
          <FirstShiftChecklistCard
            checklist={checklist}
            onOpenSheet={() => setSheetOpen(true)}
            onHide={() => {
              window.localStorage.setItem("cypressbound-checklist-dismissed", "1");
              setChecklistOpen(false);
              void api(`/api/quick-start?${storeQuery}`, { method: "POST", body: JSON.stringify({ checklist, dismissed: true }) });
            }}
          />
        ) : null}
        {boot && screen === "floor" && quickStartOpen && boot.stats.samples > 0 ? (
          <div className="banner sample-banner">
            Sample floor is loaded and labeled Sample. Clear it before scanning real Ingram inventory. Sample rows stay out of Square and marketplace files.
            <button className="btn copper" style={{ marginLeft: 10 }} type="button" onClick={() => {
              api(`/api/sample?${storeQuery}`, { method: "POST" }).then(() => reload()).catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not clear sample data."));
            }}>Clear sample data / start clean floor scan</button>
          </div>
        ) : null}
        {boot && (screen === "floor" || screen === "trade") ? <FundraiserCounterStrip storeQuery={storeQuery} onOpenCustomer={() => setCustomerOpen(true)} /> : null}
        {boot && screen === "floor" && floorNotice ? <div className="banner" role="status">{floorNotice}</div> : null}
        {boot && screen === "floor" ? <FloorScreen storeId={boot.store.id} storeQuery={storeQuery} operator={boot.viewer.name} stats={boot.stats} onChanged={() => reload()} onError={setError} onScanned={markFloorScan} onSaved={(item) => { setLabelItem(item); setLabelTick((value) => value + 1); setFloorNotice(`Saved ${item.title?.trim() || "item"}.`); window.scrollTo({ top: 0, behavior: "smooth" }); }} onShare={(kind, item) => { setSharePreset({ kind, item }); openScreen("share"); }} /> : null}
        {boot && screen === "floor" ? <BarcodeLabelCard storeQuery={storeQuery} focusItem={labelItem} refreshKey={labelTick} onError={setError} /> : null}
        {boot && screen === "floor" ? <NudgesPanel storeQuery={storeQuery} onError={setError} /> : null}
        {boot && screen === "trade" ? <TradeScreen storeQuery={storeQuery} storeName={boot.branding?.display_name || boot.store.display_name} receiptFooter={boot.branding?.receipt_footer || boot.store.address} onChanged={() => { markChecklist({ trade_in: true }); reload(); }} onError={setError} /> : null}
        {boot && screen === "inbox" ? <InboxScreen storeQuery={storeQuery} onError={(value) => { markChecklist({ inbox_customer: true }); setError(value); }} /> : null}
        {boot && screen === "fundraiser" ? <FundraiserScreen storeQuery={storeQuery} onError={setError} /> : null}
        {boot && screen === "chat" ? <ChatPreviewScreen storeQuery={storeQuery} storeSlug={boot.store.slug} onError={setError} /> : null}
        {boot && screen === "embeds" ? <EmbedStudioScreen storeQuery={storeQuery} storeSlug={boot.store.slug} onError={setError} /> : null}
        {boot && screen === "share" ? <ShareStudioScreen storeQuery={storeQuery} storeName={boot.branding?.display_name || boot.store.display_name} address={boot.store.address} branding={boot.branding} preset={sharePreset} onError={setError} /> : null}
        {boot && screen === "sell" ? <SellScreen storeQuery={storeQuery} boot={boot} onError={setError} onPreview={() => markChecklist({ square_preview: true })} onSold={() => reload()} /> : null}
        {boot && screen === "orders" ? <OrdersScreen storeQuery={storeQuery} role={boot.role} onChanged={() => reload()} onError={setError} /> : null}
        {boot && screen === "insights" ? <InsightsReorderScreen storeQuery={storeQuery} role={boot.role} onError={setError} /> : null}
        {boot && screen === "billing" ? <PlanBillingScreen storeQuery={storeQuery} onError={setError} /> : null}
        {boot && screen === "settings" ? <SettingsScreen storeQuery={storeQuery} boot={boot} onChanged={() => reload()} onError={setError} /> : null}
        {boot && screen === "support" ? <SupportTicketsScreen storeQuery={storeQuery} role={boot.role} refreshKey={supportTick} onError={setError} /> : null}
        {boot && screen === "newsletter" ? <NewsletterScreen storeQuery={storeQuery} role={boot.role} storeName={boot.branding?.display_name || boot.store.display_name} address={boot.store.address} branding={boot.branding} onError={setError} /> : null}
      </main>
      {boot ? (
        <button className="support-fab" type="button" onClick={() => setSupportOpen(true)}>Report a Bug / Support</button>
      ) : null}
      {boot ? (
        <div className="support-dock">
          <button
            className="btn"
            type="button"
            onPointerUp={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setSupportOpen(true);
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setSupportOpen(true);
            }}
          >Report a Bug / Support</button>
        </div>
      ) : null}
      {boot ? (
        <SupportTicketModal
          open={supportOpen}
          storeId={boot.store.id}
          storeQuery={storeQuery}
          storeName={boot.branding?.display_name || boot.store.display_name}
          role={boot.role}
          screen={screen}
          timezone={boot.store.timezone || "America/Chicago"}
          onClose={() => setSupportOpen(false)}
          onCreated={(label) => {
            setSupportToast(`Ticket ${label} saved. You can track it anytime in Support Tickets.`);
            setSupportTick((value) => value + 1);
          }}
          onError={setError}
        />
      ) : null}
      <CustomerDrawer open={customerOpen} storeQuery={storeQuery} onClose={() => setCustomerOpen(false)} onError={setError} onOpened={() => markChecklist({ inbox_customer: true })} />
      <ClerkSwitchModal
        storeQuery={storeQuery}
        open={clerkSwitchOpen}
        onClose={() => setClerkSwitchOpen(false)}
        onSwitched={(clerk) => setCounterClerk(clerk.display_name)}
        onError={setError}
      />
      <QuickLaunchDrawer open={linksOpen} storeQuery={storeQuery} onClose={() => setLinksOpen(false)} onError={setError} />
      <KerriCounterCheatSheet open={sheetOpen} onClose={() => setSheetOpen(false)} storeName={boot?.branding?.display_name || boot?.store.display_name} address={boot?.store.address} logoUrl={boot?.branding?.logo_url} receiptFooter={boot?.branding?.receipt_footer} />
      {moreOpen ? (
        <div className="drawer-backdrop" onClick={() => setMoreOpen(false)}>
          <aside className="drawer more-drawer" onClick={(event) => event.stopPropagation()}>
            <button className="btn" type="button" onClick={() => { openScreen("fundraiser"); setMoreOpen(false); }}>Fundraiser</button>
            <button className="btn" type="button" onClick={() => { setCustomerOpen(true); setMoreOpen(false); }}>Customer</button>
            <button className="btn" type="button" onClick={() => { openScreen("settings"); setMoreOpen(false); }}>Settings</button>
            <button className="btn" type="button" onClick={() => { openScreen("orders"); setMoreOpen(false); }}>Orders & requests</button>
            <button className="btn" type="button" onClick={() => { openScreen("insights"); setMoreOpen(false); }}>Insights & Reorder</button>
            <button className="btn" type="button" onClick={() => { openScreen("billing"); setMoreOpen(false); }}>Plan & Billing</button>
            <button className="btn" type="button" onClick={() => { openScreen("chat"); setMoreOpen(false); }}>Storefront chat</button>
            <button className="btn" type="button" onClick={() => { openScreen("embeds"); setMoreOpen(false); }}>Embeds</button>
            <button className="btn" type="button" onClick={() => { openScreen("share"); setMoreOpen(false); }}>Share</button>
            <button className="btn" type="button" onClick={() => { setLinksOpen(true); setMoreOpen(false); }}>Quick-Launch Links</button>
            <button className="btn" type="button" onClick={() => { setChecklistOpen(true); setSheetOpen(true); setMoreOpen(false); }}>? Quick Start / Cheat Sheet</button>
            <button className="btn" type="button" onClick={() => { setSupportOpen(true); setMoreOpen(false); }}>Report a Bug / Support</button>
            <button className="btn" type="button" onClick={() => { openScreen("newsletter"); setMoreOpen(false); }}>Newsletter</button>
            <button className="btn" type="button" onClick={() => { openScreen("support"); setMoreOpen(false); }}>Support Tickets</button>
          </aside>
        </div>
      ) : null}
      <MobileBottomNav screen={screen} inboxCount={inboxCount} onOpen={(id) => openScreen(id)} onMore={() => setMoreOpen(true)} />
      <footer>
        © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. {BRAND.displayName} is proprietary bookstore software. Flagship deployment: The Printed Page, Ingram, TX.
      </footer>
    </div>
  );
}

function FloorScreen({ storeId, storeQuery, operator, stats, onChanged, onError, onScanned, onSaved, onShare }: { storeId: string; storeQuery: string; operator: string; stats: Bootstrap["stats"]; onChanged: () => void; onError: (value: string) => void; onScanned: () => void; onSaved: (item: Item) => void; onShare: (kind: ShareKind, item: Item) => void }) {
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupNote, setLookupNote] = useState("");
  const lookupResultRef = useRef<HTMLElement | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [form, setForm] = useState({
    item_type: "book_new",
    title: "",
    author: "",
    publisher: "",
    publication_year: "",
    binding: "",
    condition_grade: "NEW",
    shelf_section: "",
    shelf_bin: "",
    qty_on_hand: "1",
    cost: "",
    retail: "",
    online_eligible: false,
    online_channel: "AMZ",
    online_price: "",
    cover_url: "",
    category: "",
    metadata_source: "manual",
    isbn_13: "",
  });
  const [editing, setEditing] = useState<Item | null>(null);
  const [editForm, setEditForm] = useState({ title: "", author: "", retail: "", qty: "", condition: "NEW", shelf_section: "", shelf_bin: "", reorder_point: "2", online_eligible: false, square_variation_id: "" });
  const [duplicateChoice, setDuplicateChoice] = useState(false);

  const loadItems = useCallback(async () => {
    const params = new URLSearchParams(storeQuery);
    if (q) params.set("q", q);
    if (type) params.set("type", type);
    const data = await api<{ items: Item[] }>(`/api/catalog?${params.toString()}`);
    setItems(data.items);
  }, [q, storeQuery, type]);

  useEffect(() => { loadItems().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load inventory.")); }, [loadItems, onError]);

  const runLookup = useCallback(async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setLookupBusy(true);
    setLookupNote("Looking up that code…");
    try {
      const data = await api<Lookup>(`/api/lookup?${storeQuery}`, { method: "POST", body: JSON.stringify({ code: trimmed }) });
      if (data.normalized.kind === "unknown" && !data.normalized.isbn13 && !data.local.length) {
        onError("That doesn't look like an ISBN or UPC. You can still add the title by hand.");
      }
      setLookup(data);
      const meta = data.metadata;
      const local = data.local[0];
      const found = Boolean(meta?.title || local?.title);
      setLookupNote(data.metadataNote || (found
        ? `Found ${meta?.title || local?.title}.`
        : "No book information was found for that code. You can still add the title by hand."));
      setForm((current) => ({
        ...current,
        item_type: data.normalized.isbn13 ? current.item_type : "convenience_packaged",
        title: meta?.title || local?.title || current.title,
        author: meta?.author || local?.author || "",
        publisher: meta?.publisher || "",
        publication_year: meta?.publication_year ? String(meta.publication_year) : "",
        binding: meta?.binding || "",
        retail: meta?.list_price_cents ? (meta.list_price_cents / 100).toFixed(2) : local?.retail_price_cents ? (local.retail_price_cents / 100).toFixed(2) : current.retail,
        cover_url: meta?.cover_url || "",
        category: meta?.category || "",
        metadata_source: meta?.metadata_source || "manual",
        isbn_13: data.normalized.isbn13 || "",
        condition_grade: current.item_type === "book_used" ? "VG" : "NEW",
      }));
      window.requestAnimationFrame(() => {
        lookupResultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        lookupResultRef.current?.focus({ preventScroll: true });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Lookup failed.";
      setLookupNote(message);
      onError(message);
    } finally {
      setLookupBusy(false);
    }
  }, [onError, storeQuery]);

  function openEditor(item: Item) {
    setEditing(item);
    setEditForm({
      title: item.title,
      author: item.author || "",
      retail: item.retail_price_cents == null ? "" : (item.retail_price_cents / 100).toFixed(2),
      qty: String(item.qty_on_hand),
      condition: item.condition_grade || "NEW",
      shelf_section: item.shelf_section || "",
      shelf_bin: item.shelf_bin || "",
      reorder_point: String(item.reorder_point ?? 2),
      online_eligible: item.online_eligible,
      square_variation_id: item.square_variation_id || "",
    });
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      const data = await api<{ item: Item }>(`/api/catalog/${editing.id}?${storeQuery}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editForm.title,
          author: editForm.author,
          retail_price_cents: editForm.retail ? Math.round(Number(editForm.retail) * 100) : null,
          qty_on_hand: Number(editForm.qty),
          condition_grade: editForm.condition,
          shelf_section: editForm.shelf_section,
          shelf_bin: editForm.shelf_bin,
          reorder_point: Number(editForm.reorder_point),
          online_eligible: editForm.online_eligible,
          online_channel: "AMZ",
          online_list_price_cents: editForm.retail ? Math.round(Number(editForm.retail) * 100) : null,
          square_variation_id: editForm.square_variation_id,
        }),
      });
      setEditing(null);
      onSaved(data.item);
      await loadItems();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update that item.");
    }
  }

  async function saveItem(options?: { confirmAdd?: boolean; separateCopy?: boolean }) {
    if (lookup?.local.length && !options?.confirmAdd && !options?.separateCopy) {
      setDuplicateChoice(true);
      return;
    }
    try {
      const data = await api<{ item: Item }>(`/api/catalog?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          code: form.isbn_13,
          publication_year: form.publication_year ? Number(form.publication_year) : null,
          qty_on_hand: options?.confirmAdd ? 1 : Number(form.qty_on_hand || 1),
          cost_cents: form.cost ? Math.round(Number(form.cost) * 100) : null,
          retail_price_cents: form.retail ? Math.round(Number(form.retail) * 100) : null,
          online_list_price_cents: form.online_price ? Math.round(Number(form.online_price) * 100) : (form.retail ? Math.round(Number(form.retail) * 100) : null),
          confirm_add_stock: options?.confirmAdd === true,
          separate_copy: options?.separateCopy === true,
        }),
      });
      setLookup(null);
      setDuplicateChoice(false);
      onSaved(data.item);
      await loadItems();
      onChanged();
    } catch (err) {
      const failure = err as Error & { status?: number };
      if (failure.status === 409) {
        setDuplicateChoice(true);
        return;
      }
      onError(err instanceof Error ? err.message : "Could not save item.");
    }
  }

  async function adjust(id: string, action: "adjust" | "sold", delta?: number) {
    try {
      await api(`/api/catalog/${id}?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ action, delta }) });
      await loadItems();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update quantity.");
    }
  }

  return (
    <>
      <FloorScanPanel storeId={storeId} storeQuery={storeQuery} operator={operator} onSynced={() => { void loadItems(); onChanged(); }} onError={onError} onScanned={onScanned} onLookup={(value) => { void runLookup(value); }} lookupBusy={lookupBusy} lookupNote={lookupNote} />
      <div className="stats">
        <div className="stat"><span className="muted">Titles</span><b>{stats.titles}</b></div>
        <div className="stat"><span className="muted">Units on hand</span><b>{stats.units}</b></div>
        <div className="stat"><span className="muted">Inventory retail</span><b>{money(stats.retailCents)}</b></div>
        <div className="stat"><span className="muted">Online eligible</span><b>{stats.online}</b></div>
      </div>
      <section className="card lookup-help" id="floor-lookup-result" ref={lookupResultRef} tabIndex={-1}>
        <h2>Look up a title</h2>
        <p className="muted">Use the scan box above. Switch it to Look Up, then scan. ISBN-10 is converted to ISBN-13 automatically.</p>
        {lookup?.wishlists?.length ? (
          <div className="banner match">
            Customer request match: {lookup.wishlists.map((row) => `${row.request_id} — ${row.customer_name} — ${row.preferred_contact}`).join("; ")}
          </div>
        ) : null}
        {lookup ? (
          <div className="grid-2">
            <div>
              <div style={{ display: "flex", gap: 12 }}>
                {form.cover_url.startsWith("https://") ? (
                  // External Open Library / Google Books cover URLs are not known at build time.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="cover" src={form.cover_url} alt="" referrerPolicy="no-referrer" />
                ) : null}
                <div>
                  <strong>{form.title || "No catalog match yet"}</strong>
                  <div className="muted">{form.author || "Author unknown"} · {lookup.normalized.isbn13 || lookup.normalized.lookup}</div>
                  <div className="muted">On hand: {lookup.onHand} · Source: {form.metadata_source.replaceAll("_", " ")}</div>
                </div>
              </div>
              {lookup.local.length ? (
                <div className="banner">
                  <p>Already in inventory — Edit or add stock (+1)</p>
                  <p className="muted">{lookup.local.map((item) => `${item.title} · ${item.sku} (${item.qty_on_hand})`).join(", ")}</p>
                  <div className="toolbar">
                    <button className="btn" type="button" onClick={() => openEditor(lookup.local[0])}>Edit</button>
                    <button className="btn primary" type="button" onClick={() => void saveItem({ confirmAdd: true })}>Add stock (+1)</button>
                    <button className="btn" type="button" onClick={() => void saveItem({ separateCopy: true })}>Add as separate copy/condition</button>
                  </div>
                </div>
              ) : <p className="muted">Not in this store yet. Confirm the fields and add it.</p>}
            </div>
            <div className="fields">
              <label className="field">Item type
                <select value={form.item_type} onChange={(event) => setForm({ ...form, item_type: event.target.value, condition_grade: event.target.value === "book_new" ? "NEW" : event.target.value === "book_used" ? "VG" : "" })}>
                  <option value="book_new">New book</option>
                  <option value="book_used">Used book</option>
                  <option value="convenience_packaged">Coffee / convenience / merch UPC</option>
                  <option value="merch_gift">Gift / merch</option>
                </select>
              </label>
              <label className="field">Condition
                <select value={form.condition_grade} onChange={(event) => setForm({ ...form, condition_grade: event.target.value })}>
                  <option value="NEW">New</option>
                  <option value="LN">Like New</option>
                  <option value="VG">Very Good</option>
                  <option value="G">Good</option>
                  <option value="A">Acceptable</option>
                </select>
              </label>
              <label className="field span">Title<input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
              <label className="field">Author<input value={form.author} onChange={(event) => setForm({ ...form, author: event.target.value })} /></label>
              <label className="field">Publisher<input value={form.publisher} onChange={(event) => setForm({ ...form, publisher: event.target.value })} /></label>
              <label className="field">Shelf section<input value={form.shelf_section} onChange={(event) => setForm({ ...form, shelf_section: event.target.value })} /></label>
              <label className="field">Bin<input value={form.shelf_bin} onChange={(event) => setForm({ ...form, shelf_bin: event.target.value })} /></label>
              <label className="field">Quantity<input value={form.qty_on_hand} onChange={(event) => setForm({ ...form, qty_on_hand: event.target.value })} /></label>
              <label className="field">Cost<input value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /></label>
              <label className="field">Retail price<input value={form.retail} onChange={(event) => setForm({ ...form, retail: event.target.value })} /></label>
              <label className="field">Eligible for online sale
                <select value={form.online_eligible ? "yes" : "no"} onChange={(event) => setForm({ ...form, online_eligible: event.target.value === "yes" })}>
                  <option value="no">In store only</option>
                  <option value="yes">Eligible for online sale</option>
                </select>
              </label>
              {form.online_eligible ? (
                <>
                  <label className="field">Online channel
                    <select value={form.online_channel} onChange={(event) => setForm({ ...form, online_channel: event.target.value })}>
                      <option value="AMZ">Amazon only</option>
                      <option value="EBY">eBay only</option>
                      <option value="ABE">AbeBooks only</option>
                    </select>
                  </label>
                  <label className="field">Online list price<input value={form.online_price} onChange={(event) => setForm({ ...form, online_price: event.target.value })} placeholder={form.retail || "Separate from shelf price"} /></label>
                </>
              ) : null}
              <button className="btn primary" type="button" onClick={() => void saveItem()}>Add to inventory</button>
              {duplicateChoice ? <p className="banner">Already in inventory — Edit or add stock (+1), or add it as a separate copy.</p> : null}
            </div>
          </div>
        ) : <p className="muted">Scan a barcode to look up a title, then add it to the floor.</p>}
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <div className="toolbar">
          <input className="search-wide" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search title, author, SKU, ISBN" />
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">All types</option>
            <option value="book_new">New books</option>
            <option value="book_used">Used books</option>
            <option value="convenience_packaged">Convenience</option>
          </select>
        </div>
        {items.length === 0 ? <p className="muted">No titles on the floor yet. Scan the first book above.</p> : null}
        <div className="inventory-cards">
          {items.map((item) => (
            <article key={item.id} className="inventory-card">
              <strong>{item.title}{item.is_sample ? " · sample" : ""}</strong>
              <div className="muted">{item.author || "—"} · {item.sku}</div>
              <div>{item.condition_grade || "—"} · {[item.shelf_section, item.shelf_bin].filter(Boolean).join(" / ") || "No shelf"} · Qty {item.qty_on_hand}</div>
              <div>{money(item.retail_price_cents)}</div>
              <div className="row-actions">
                <button className="btn" type="button" onClick={() => openEditor(item)}>Edit</button>
                <button className="btn" type="button" onClick={() => void adjust(item.id, "adjust", 1)}>+1</button>
                <button className="btn" type="button" onClick={() => void adjust(item.id, "adjust", -1)}>-1</button>
                <button className="btn" type="button" onClick={() => void adjust(item.id, "sold")}>Mark sold</button>
                <button className="btn" type="button" onClick={() => onShare("NEW_ARRIVAL", item)}>Share New Arrival</button>
                <button className="btn" type="button" onClick={() => onShare("STAFF_PICK", item)}>Staff Pick</button>
              </div>
            </article>
          ))}
        </div>
        <div className="table-wrap inventory-table">
        <table>
          <thead><tr><th>Item</th><th>SKU</th><th>Condition</th><th>Shelf</th><th>Qty</th><th>Retail</th><th></th></tr></thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} onClick={() => openEditor(item)}>
                <td>{item.title}{item.is_sample ? " · sample" : ""}<div className="muted">{item.author}</div></td>
                <td>{item.sku}</td>
                <td>{item.condition_grade || "—"}</td>
                <td>{[item.shelf_section, item.shelf_bin].filter(Boolean).join(" / ") || "—"}</td>
                <td>{item.qty_on_hand}{item.qty_on_hand <= (item.reorder_point ?? 2) ? <div className="pill pill-canceled">{item.qty_on_hand === 0 ? "Out of stock" : "Low stock"}</div> : null}</td>
                <td>{money(item.retail_price_cents)}{item.online_eligible ? <div className="pill pill-received">Online eligible</div> : null}</td>
                <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                  <button className="btn" type="button" onClick={() => openEditor(item)}>Edit</button>
                  <button className="btn" type="button" onClick={() => void adjust(item.id, "adjust", 1)}>+1</button>
                  <button className="btn" type="button" onClick={() => void adjust(item.id, "adjust", -1)}>-1</button>
                  <button className="btn" type="button" onClick={() => void adjust(item.id, "sold")}>Mark sold</button>
                  <button className="btn" type="button" onClick={() => onShare("NEW_ARRIVAL", item)}>Share New Arrival</button>
                  <button className="btn" type="button" onClick={() => onShare("STAFF_PICK", item)}>Staff Pick</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
      {editing ? (
        <div className="drawer-backdrop" onClick={() => setEditing(null)}>
          <aside className="drawer" onClick={(event) => event.stopPropagation()} aria-label="Edit inventory item">
            <h2>Edit item</h2>
            <div className="fields">
              <label className="field span">Title<input value={editForm.title} onChange={(event) => setEditForm({ ...editForm, title: event.target.value })} /></label>
              <label className="field">Author<input value={editForm.author} onChange={(event) => setEditForm({ ...editForm, author: event.target.value })} /></label>
              <label className="field">Retail price<input value={editForm.retail} onChange={(event) => setEditForm({ ...editForm, retail: event.target.value })} /></label>
              <label className="field">Qty on hand<input value={editForm.qty} onChange={(event) => setEditForm({ ...editForm, qty: event.target.value })} /></label>
              <label className="field">Condition
                <select value={editForm.condition} onChange={(event) => setEditForm({ ...editForm, condition: event.target.value })}>
                  <option value="NEW">New</option>
                  <option value="LN">Like New</option>
                  <option value="VG">Very Good</option>
                  <option value="G">Good</option>
                  <option value="A">Acceptable</option>
                </select>
              </label>
              <label className="field">Shelf section<input value={editForm.shelf_section} onChange={(event) => setEditForm({ ...editForm, shelf_section: event.target.value })} /></label>
              <label className="field">Bin<input value={editForm.shelf_bin} onChange={(event) => setEditForm({ ...editForm, shelf_bin: event.target.value })} /></label>
              <label className="field">Reorder point<input value={editForm.reorder_point} onChange={(event) => setEditForm({ ...editForm, reorder_point: event.target.value })} /></label>
              <label className="field span">Square item code<input value={editForm.square_variation_id} onChange={(event) => setEditForm({ ...editForm, square_variation_id: event.target.value })} placeholder="Paste the Square variation ID" /></label>
              <p className="muted span">Link this item to Square so a Square sale lowers the stock count here. You can find the variation ID in Square, or use Match Square items in Settings.</p>
              <label className="field">Online eligibility
                <select value={editForm.online_eligible ? "yes" : "no"} onChange={(event) => setEditForm({ ...editForm, online_eligible: event.target.value === "yes" })}>
                  <option value="no">In store only</option>
                  <option value="yes">Eligible for online sale</option>
                </select>
              </label>
            </div>
            <div className="toolbar">
              <button className="btn primary" type="button" onClick={() => void saveEdit()}>Save item</button>
              <button className="btn" type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}

function TradeScreen({ storeQuery, storeName, receiptFooter, onChanged, onError }: { storeQuery: string; storeName: string; receiptFooter: string; onChanged: () => void; onError: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [seller, setSeller] = useState("");
  const [payout, setPayout] = useState("STORE_CREDIT");
  const [cashApproved, setCashApproved] = useState(false);
  const [lines, setLines] = useState<TradeLine[]>([]);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [scanNote, setScanNote] = useState("");
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualAuthor, setManualAuthor] = useState("");
  const [manualPrice, setManualPrice] = useState("");

  useEffect(() => { inputRef.current?.focus(); }, []);

  const totals = useMemo(() => ({
    credit: payout === "CASH_EXCEPTION" ? 0 : lines.filter((line) => line.accepted).reduce((sum, line) => sum + line.creditCents, 0),
    cash: payout === "CASH_EXCEPTION" ? lines.filter((line) => line.accepted).reduce((sum, line) => sum + line.cashCents, 0) : 0,
    accepted: lines.filter((line) => line.accepted).length,
    rejected: lines.filter((line) => !line.accepted).length,
  }), [lines, payout]);

  async function requote(next: TradeLine[]) {
    try {
      const data = await api<{ quotes: Array<{ creditCents: number; cashCents: number; shelfPriceCents: number; note: string; onHand: number; wishlists: TradeLine["wishlists"]; accepted: boolean; listPriceAssumed: boolean; sticker: { label: string } }> }>(
        `/api/trade-in?${storeQuery}`,
        { method: "POST", body: JSON.stringify({ action: "quote", lines: next }) },
      );
      setLines(next.map((line, index) => ({
        ...line,
        creditCents: data.quotes[index]?.creditCents ?? 0,
        cashCents: data.quotes[index]?.cashCents ?? 0,
        shelfPriceCents: data.quotes[index]?.shelfPriceCents ?? 0,
        stickerLabel: data.quotes[index]?.sticker?.label ?? "",
        note: data.quotes[index]?.note ?? "",
        onHand: data.quotes[index]?.onHand ?? 0,
        wishlists: data.quotes[index]?.wishlists ?? [],
        list_price_assumed: data.quotes[index]?.listPriceAssumed ?? line.list_price_assumed,
        accepted: line.condition_grade === "REJECT_DONATE" || tradeInLineBlocked({
          title: line.title,
          listPriceAssumed: data.quotes[index]?.listPriceAssumed ?? line.list_price_assumed,
          listCents: line.list_cents,
        }) ? false : line.accepted,
      })));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not re-quote the batch.");
    }
  }

  async function scan(value: string) {
    try {
      const data = await api<Lookup>(`/api/lookup?${storeQuery}`, { method: "POST", body: JSON.stringify({ code: value }) });
      const decision = tradeInScanDecision({ isbn13: data.normalized.isbn13, localCount: data.local.length });
      if (decision === "reject") {
        setScanNote(NON_BOOK_BARCODE_MESSAGE);
        setManualOpen(true);
        setCode("");
        inputRef.current?.focus();
        return;
      }
      const meta = data.metadata;
      const local = data.local[0];
      const foundTitle = meta?.title || local?.title || "";
      const foundPrice = meta?.list_price_cents || local?.retail_price_cents || 0;
      const titleMissing = !foundTitle;
      const assumed = !foundPrice;
      const line: TradeLine = {
        code: value,
        isbn_13: data.normalized.isbn13 || local?.isbn_13 || "",
        title: titleMissing ? TITLE_NOT_FOUND : foundTitle,
        title_missing: titleMissing,
        author: meta?.author || local?.author || "",
        publisher: meta?.publisher || "",
        publication_year: meta?.publication_year ?? null,
        binding: meta?.binding || "",
        cover_url: meta?.cover_url || "",
        metadata_source: meta?.metadata_source || (local ? "manual" : "manual"),
        list_cents: foundPrice,
        list_price_assumed: assumed,
        condition_grade: "VG",
        buyback_category: data.suggestedCategory || "OTHER",
        accepted: !assumed && !titleMissing,
        onHand: data.onHand,
        creditCents: 0,
        cashCents: 0,
        shelfPriceCents: 0,
        stickerLabel: "",
        note: "",
        wishlists: data.wishlists,
      };
      setScanNote(titleMissing
        ? "Title not found. Enter the title before this book can be accepted."
        : assumed
          ? "List price not found. Enter a list price before this book can be accepted."
          : "");
      await requote([line, ...lines]);
      setCode("");
      inputRef.current?.focus();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Trade-in scan failed.";
      setScanNote(message);
      onError(message);
    }
  }

  async function addManualLine() {
    const title = manualTitle.trim();
    const cents = Math.round(Number(manualPrice) * 100);
    if (!title) {
      setScanNote("Enter the title for a book with no barcode.");
      return;
    }
    if (!Number.isFinite(cents) || cents <= 0) {
      setScanNote("Enter a list price before this book can be accepted.");
      return;
    }
    const line: TradeLine = {
      code: `manual-${Date.now()}`,
      isbn_13: "",
      title,
      author: manualAuthor.trim(),
      publisher: "",
      publication_year: null,
      binding: "",
      cover_url: "",
      metadata_source: "manual",
      list_cents: cents,
      list_price_assumed: false,
      condition_grade: "VG",
      buyback_category: "OTHER",
      accepted: true,
      onHand: 0,
      creditCents: 0,
      cashCents: 0,
      shelfPriceCents: 0,
      stickerLabel: "",
      note: "",
      wishlists: [],
    };
    setScanNote("");
    setManualOpen(false);
    setManualTitle("");
    setManualAuthor("");
    setManualPrice("");
    await requote([line, ...lines]);
  }

  async function acceptBatch() {
    try {
      const data = await api<{ buybackNumber: string; creditCents: number; cashCents: number; acceptedCount: number; receipts: Receipt["lines"] }>(`/api/trade-in?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ seller_display_name: seller, payout_method: payout, cash_approved: cashApproved, lines }),
      });
      setReceipt({
        buybackNumber: data.buybackNumber,
        seller,
        payout,
        creditCents: data.creditCents,
        cashCents: data.cashCents,
        acceptedCount: data.acceptedCount,
        lines: data.receipts,
      });
      setLines([]);
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not accept the batch.");
    }
  }

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Used-book buy desk</h2>
        <form className="scanrow" onSubmit={(event) => { event.preventDefault(); void scan(code); }}>
          <input ref={inputRef} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Scan the next used book" />
          <button className="btn primary" type="submit">Add to batch</button>
          <CameraScan onCode={(value) => void scan(value)} />
        </form>
        {scanNote ? <p className="banner" role="status">{scanNote}</p> : null}
        {manualOpen ? (
          <div className="sheet">
            <p className="muted">Enter a book with no barcode, or one whose title was not found.</p>
            <label className="field">Title<input value={manualTitle} onChange={(event) => setManualTitle(event.target.value)} /></label>
            <label className="field">Author<input value={manualAuthor} onChange={(event) => setManualAuthor(event.target.value)} /></label>
            <label className="field">List price<input className="trade-price-input" inputMode="decimal" value={manualPrice} onChange={(event) => setManualPrice(event.target.value)} placeholder="0.00" /></label>
            <button className="btn primary" type="button" onClick={() => void addManualLine()}>Add book by hand</button>
          </div>
        ) : (
          <button className="btn" type="button" onClick={() => setManualOpen(true)}>No barcode / enter title by hand</button>
        )}
        {lines.length === 0 ? <p className="muted">Scan a used book to start this buy.</p> : null}
        {lines.map((line, index) => (
          <div key={`${line.code}-${index}`} className="card" style={{ marginBottom: 8 }}>
            {line.title_missing || line.title === TITLE_NOT_FOUND ? (
              <label className="field">Title not found
                <input value={line.title === TITLE_NOT_FOUND ? "" : line.title} placeholder="Enter the title" onChange={(event) => {
                  const title = event.target.value;
                  setLines(lines.map((row, rowIndex) => rowIndex === index ? { ...row, title: title || TITLE_NOT_FOUND, title_missing: !title.trim() } : row));
                }} onBlur={(event) => {
                  const title = event.currentTarget.value.trim();
                  const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, title: title || TITLE_NOT_FOUND, title_missing: !title, accepted: Boolean(title) && !row.list_price_assumed } : row);
                  void requote(next);
                }} />
              </label>
            ) : <strong>{line.title}</strong>}
            <div className="muted">{line.author} · on hand {line.onHand} · shelf {line.list_price_assumed ? "—" : money(line.shelfPriceCents)} · {line.stickerLabel || "Sticker pending"}</div>
            {line.list_price_assumed ? <div className="banner">List price not found. Enter a list price before this book can be accepted. <a href="#competitor-pricing">Check competitor prices</a></div> : null}
            <div id="competitor-pricing" className="comp-lookup">
              <strong>Competitor Pricing Lookup</strong>
              <div className="toolbar">
                {line.isbn_13 ? [
                  ["Amazon", `https://www.amazon.com/s?k=${line.isbn_13}`],
                  ["AbeBooks", `https://www.abebooks.com/servlet/SearchResults?isbn=${line.isbn_13}`],
                  ["eBay Sold", `https://www.ebay.com/sch/i.html?_nkw=${line.isbn_13}&LH_Sold=1&LH_Complete=1`],
                  ["ThriftBooks", `https://www.thriftbooks.com/browse/?b.search=${line.isbn_13}`],
                  ["BookFinder", `https://www.bookfinder.com/search/?isbn=${line.isbn_13}&mode=isbn&st=sr&ac=qr`],
                ].map(([label, href]) => (
                  <a key={label} className="btn" href={href} target="_blank" rel="noreferrer">{label}</a>
                )) : <span className="muted">Scan an ISBN to open marketplace comps.</span>}
                <button className="btn" type="button" onClick={() => {
                  if (!line.isbn_13) return;
                  void api<{ data?: { suggested_list_cents?: number | null } }>(`/api/v1/staff/pricing/comps?isbn=${encodeURIComponent(line.isbn_13)}&${storeQuery}`)
                    .then((payload) => {
                      const cents = payload.data?.suggested_list_cents;
                      if (!cents) {
                        setLines((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, comp_note: "No list price came back from the free comps. Enter a price by hand." } : row));
                        setScanNote("No list price came back from the free comps. Enter a price by hand.");
                        return;
                      }
                      const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, list_cents: cents, list_price_assumed: false, accepted: row.title !== TITLE_NOT_FOUND && !row.title_missing, comp_source: "google_books", comp_price_cents: cents, comp_note: "" } : row);
                      void requote(next);
                    })
                    .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load competitor prices."));
                }}>Fetch free comps</button>
              </div>
              {line.comp_note ? <p className="banner" role="status">{line.comp_note}</p> : null}
              <label className="field">Manual comp ($)
                <input
                  placeholder="Enter a seen price"
                  onBlur={(event) => {
                    const cents = Math.round(Number(event.currentTarget.value) * 100);
                    if (!line.isbn_13 || !Number.isFinite(cents) || cents <= 0) return;
                    void api<{ data?: { suggested_resale_cents?: number; trade_in_credit_cents?: number; online_eligible?: boolean; duplicate_cap_note?: string | null } }>(`/api/v1/staff/pricing/comps?${storeQuery}`, {
                      method: "POST",
                      body: JSON.stringify({ isbn: line.isbn_13, price_cents: cents, source: "manual", condition_grade: line.condition_grade, buyback_category: line.buyback_category, on_hand: line.onHand }),
                    }).then((payload) => {
                      const next = lines.map((row, rowIndex) => rowIndex === index ? {
                        ...row,
                        list_cents: cents,
                        list_price_assumed: false,
                        comp_source: "manual",
                        comp_price_cents: cents,
                        shelfPriceCents: payload.data?.suggested_resale_cents ?? row.shelfPriceCents,
                        creditCents: payload.data?.trade_in_credit_cents ?? row.creditCents,
                        note: payload.data?.duplicate_cap_note || row.note,
                      } : row);
                      void requote(next).then(() => {
                        if (payload.data?.duplicate_cap_note) {
                          setLines((current) => current.map((row, rowIndex) => rowIndex === index ? {
                            ...row,
                            note: payload.data?.duplicate_cap_note || row.note,
                            shelfPriceCents: payload.data?.suggested_resale_cents ?? row.shelfPriceCents,
                            stickerLabel: payload.data?.suggested_resale_cents ? `Market shelf from manual comp` : row.stickerLabel,
                          } : row));
                        }
                      });
                    }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that comp."));
                  }}
                />
              </label>
              {line.shelfPriceCents > 0 ? <div className={estimateOnlineNet(line.shelfPriceCents) >= 800 ? "pill pill-received" : "pill"}>{estimateOnlineNet(line.shelfPriceCents) >= 800 ? "Online eligible (≥ $8.00 net)" : "Below the $8.00 online net"}</div> : null}
            </div>
            {line.stickerLabel ? <div className="muted">Sticker: {line.stickerLabel}</div> : null}
            {line.wishlists.length ? <div className="banner match">Wishlist: {line.wishlists.map((row) => `${row.request_id} ${row.customer_name}`).join(", ")}</div> : null}
            <div className="fields">
              <label className="field">Grade
                <select value={line.condition_grade} onChange={(event) => {
                  const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, condition_grade: event.target.value, accepted: event.target.value !== "REJECT_DONATE" } : row);
                  void requote(next);
                }}>
                  <option value="LN">Like New</option>
                  <option value="VG">Very Good</option>
                  <option value="G">Good</option>
                  <option value="A">Acceptable</option>
                  <option value="REJECT_DONATE">Reject / donate</option>
                </select>
              </label>
              <label className="field">Category
                <select value={line.buyback_category} onChange={(event) => {
                  const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, buyback_category: event.target.value } : row);
                  void requote(next);
                }}>
                  <option value="HILL_COUNTRY_TEXAS_HISTORY">Hill Country & Texas History</option>
                  <option value="MILITARY_VETERAN_NONFICTION">Military & Veteran</option>
                  <option value="WESTERNS">Westerns</option>
                  <option value="POPULAR_FICTION_MYSTERY_SCIFI">Fiction / Mystery / Sci-Fi</option>
                  <option value="CLASSICS_LITERARY">Classics</option>
                  <option value="KIDS_YA">Kids & YA</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="field">List price
                {line.list_price_assumed ? <span className="muted">List price not found</span> : null}
                <input
                  className="trade-price-input"
                  inputMode="decimal"
                  placeholder="Enter list price"
                  value={line.list_price_assumed ? "" : (line.list_cents / 100).toFixed(2)}
                  onChange={(event) => {
                    const cents = Math.round(Number(event.target.value) * 100);
                    const priced = Number.isFinite(cents) && cents > 0;
                    const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, list_cents: priced ? cents : 0, list_price_assumed: !priced, accepted: priced && row.title !== TITLE_NOT_FOUND && !row.title_missing } : row);
                    setLines(next);
                  }}
                  onBlur={(event) => {
                    const cents = Math.round(Number(event.currentTarget.value) * 100);
                    const priced = Number.isFinite(cents) && cents > 0;
                    const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, list_cents: priced ? cents : row.list_cents, list_price_assumed: !priced, accepted: priced && row.title !== TITLE_NOT_FOUND && !row.title_missing } : row);
                    void requote(next);
                  }}
                />
              </label>
            </div>
            <p className="muted">{line.note} Credit {money(line.creditCents)} · Cash {money(line.cashCents)}</p>
            <button className="btn" type="button" onClick={() => setLines(lines.filter((_, rowIndex) => rowIndex !== index))}>Remove</button>
          </div>
        ))}
      </section>
      <aside className="card">
        <h2>Batch payout</h2>
        <label className="field">Seller name<input value={seller} onChange={(event) => setSeller(event.target.value)} /></label>
        <label className="field">Payout
          <select value={payout} onChange={(event) => setPayout(event.target.value)}>
            <option value="STORE_CREDIT">Store credit</option>
            <option value="CASH_EXCEPTION">Cash exception</option>
          </select>
        </label>
        {payout === "CASH_EXCEPTION" ? (
          <label className="field"><span><input type="checkbox" checked={cashApproved} onChange={(event) => setCashApproved(event.target.checked)} /> Owner approved cash</span></label>
        ) : null}
        <div className="receipt-box">
          <p>Accepted {totals.accepted} · Rejected {totals.rejected}</p>
          <p><strong>Store credit {money(totals.credit)}</strong></p>
          <p><strong>Cash {money(totals.cash)}</strong></p>
        </div>
        <button className="btn primary" type="button" disabled={!lines.length || lines.some((line) => line.accepted && tradeInLineBlocked({ title: line.title, listPriceAssumed: line.list_price_assumed, listCents: line.list_cents }))} onClick={() => void acceptBatch()}>Accept batch</button>
        {receipt ? (
          <div className="banner match print-receipt">
            <strong>{storeName}</strong>
            <div><strong>{receipt.buybackNumber}</strong> · {receipt.acceptedCount} accepted</div>
            <div>{receipt.seller || "Walk-in seller"} · {receipt.payout === "CASH_EXCEPTION" ? `Cash ${money(receipt.cashCents)}` : `Store credit ${money(receipt.creditCents)}`}</div>
            <ul>{receipt.lines.filter((line) => line.accepted).map((line, index) => <li key={index}>{line.title} · {receipt.payout === "CASH_EXCEPTION" ? money(line.cashCents) : money(line.creditCents)}</li>)}</ul>
            <p>{receiptFooter}</p>
            <button className="btn primary no-print" type="button" onClick={() => window.print()}>Print receipt</button>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function SellScreen({ storeQuery, boot, onError, onPreview, onSold }: { storeQuery: string; boot: Bootstrap; onError: (value: string) => void; onPreview: () => void; onSold: () => void }) {
  const [settings, setSettings] = useState<{ log: Array<{ kind: string; status: string; detail: string | null; created_at: string }>; hooks: Array<{ square_event_id: string; event_type: string; signature_valid: boolean; process_error: string | null }>; webhookPath: string } | null>(null);

  useEffect(() => {
    api<typeof settings>(`/api/settings?${storeQuery}`).then(setSettings).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load sync status."));
  }, [onError, storeQuery]);

  function download(kind: string) {
    window.location.href = `/api/export/${kind}?${storeQuery}`;
  }

  return (
    <div className="grid-2 sell-screen">
      <CounterCheckout
        storeQuery={storeQuery}
        taxRateBps={boot.store.tax_rate_bps}
        storeName={boot.branding?.display_name || boot.store.display_name}
        storeAddress={boot.store.address}
        receiptFooter={boot.branding?.receipt_footer || "Thank you for shopping with us."}
        onError={onError}
        onSold={onSold}
      />
      <section className="card">
        <h2>Square and marketplace exports</h2>
        <p className="muted">Square stays the register. Marketplace files include only one-channel items that are draft-ready or approved, in stock, and above the $8 net floor. Sample rows are left out.</p>
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={() => { onPreview(); download("square"); }}>Square bulk import CSV</button>
          <button className="btn" type="button" onClick={() => download("amazon")}>Amazon TSV</button>
          <button className="btn" type="button" onClick={() => download("ebay")}>eBay CSV</button>
          <button className="btn" type="button" onClick={() => download("abebooks")}>AbeBooks TSV</button>
        </div>
        <p className="muted">In Square, open Items → Item library → Actions → Import library, choose this CSV, and keep the Square item ID column. Leave sample data cleared before the first live import.</p>
        {boot.stats.samples > 0 ? <p className="banner">Sample rows are still on the floor. Clear sample data before importing into Square.</p> : null}
        <p>Delist alerts waiting: {boot.stats.delist}</p>
        {(settings?.log ?? []).length === 0 ? <p className="muted">No Square sync events yet.</p> : null}
      </section>
      <CatalogImportExportCard storeQuery={storeQuery} onError={onError} onChanged={() => undefined} />
      <div onClick={onPreview}>
        <SquareSyncWizard storeId={boot.store.id} environment={boot.square.environment} onError={onError} />
        <details>
          <summary>Advanced setup</summary>
          <p className="muted">Automatic Square updates. Count differences stay in the reconciliation queue until a manager resolves them.</p>
        </details>
      </div>
    </div>
  );
}

function OrdersScreen({ storeQuery, role, onChanged, onError }: { storeQuery: string; role: string; onChanged: () => void; onError: (value: string) => void }) {
  const [specialTick, setSpecialTick] = useState(0);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [orders, setOrders] = useState<Array<{ id: string; po_number: string; status: string; vendor_name: string; distributor_channel: string }>>([]);
  const [lines, setLines] = useState<Array<{ id: string; purchase_order_id: string; description: string; isbn_13: string | null; qty_ordered: number; qty_received: number; backorder_since: string | null }>>([]);
  const [vendors, setVendors] = useState<Array<{ id: string; vendor_name: string }>>([]);
  const [returns, setReturns] = useState<Array<{ id: string; return_number: string; status: string; vendor_name: string; qty: number }>>([]);
  const [requests, setRequests] = useState<Array<{ id: string; request_id: string; customer_name: string; title: string; status: string; preferred_contact: string; is_sample: boolean }>>([]);
  const [selected, setSelected] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [isbn, setIsbn] = useState("");
  const [qty, setQty] = useState("1");
  const [listPrice, setListPrice] = useState("");
  const [receiveCode, setReceiveCode] = useState("");
  const [customer, setCustomer] = useState({ customer_name: "", title: "", isbn_13: "", preferred_contact: "CALL", request_type: "NEW_SPECIAL_ORDER", phone: "" });
  const [returnForm, setReturnForm] = useState({ vendor_id: "", isbn_13: "", qty: "1", reason: "SLOW_SELLER_60_90" });

  const load = useCallback(async () => {
    setOrdersLoading(true);
    const data = await api<{ orders: typeof orders; lines: typeof lines; vendors: typeof vendors; returns: typeof returns }>(`/api/orders?${storeQuery}`);
    setOrders(data.orders);
    setLines(data.lines);
    setVendors(data.vendors);
    setReturns(data.returns);
    setVendorId((current) => current || data.vendors[0]?.id || "");
    setSelected((current) => current || data.orders[0]?.id || "");
    setReturnForm((current) => ({ ...current, vendor_id: current.vendor_id || data.vendors[0]?.id || "" }));
    const wishes = await api<{ requests: typeof requests }>(`/api/wishlists?${storeQuery}`);
    setRequests(wishes.requests.filter((row) => row.customer_name !== "Browser Walkthrough" && row.customer_name !== "Browser Tester"));
    setOrdersLoading(false);
  }, [storeQuery]);

  useEffect(() => {
    load().catch((err: unknown) => {
      setOrdersLoading(false);
      onError(err instanceof Error ? err.message : "Could not load orders.");
    });
  }, [load, onError]);

  const selectedLines = lines.filter((line) => line.purchase_order_id === selected);

  async function run(body: Record<string, unknown>) {
    try {
      const result = await api<{ wishlists?: Array<{ request_id: string; customer_name: string; preferred_contact: string }> }>(`/api/orders?${storeQuery}`, { method: "POST", body: JSON.stringify(body) });
      if (result.wishlists?.length) onError(`Customer request match: ${result.wishlists.map((row) => `${row.request_id} — ${row.customer_name} — ${row.preferred_contact}`).join("; ")}`);
      await load();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Order action failed.");
    }
  }

  return (
    <>
      <WholesaleReceivingPanel
        storeQuery={storeQuery}
        role={role}
        onError={onError}
        onReceived={(banner) => {
          if (banner) setSpecialTick((value) => value + 1);
          void load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load orders."));
          onChanged();
        }}
      />
      <SpecialOrdersPanel storeQuery={storeQuery} refreshKey={specialTick} onError={onError} />
      <div className="grid-2">
        <section className="card">
          <h2>Purchase orders</h2>
          <div className="toolbar">
            <select value={vendorId} onChange={(event) => setVendorId(event.target.value)}>
              {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.vendor_name}</option>)}
            </select>
            <button className="btn primary" type="button" onClick={() => void run({ action: "create", vendor_id: vendorId })}>New PO</button>
          </div>
          {ordersLoading ? <p className="muted" role="status">Loading wholesale orders…</p> : null}
          {!ordersLoading && orders.length === 0 ? <p className="muted">No purchase orders yet. Create one for Ingram or another vendor.</p> : null}
          <ul className="po-list">
            {orders.map((order) => (
              <li key={order.id} className={selected === order.id ? "po-row selected" : "po-row"}>
                <button className="btn" type="button" onClick={() => setSelected(order.id)}>{order.po_number}</button>
                <span>{order.vendor_name}</span>
                <span className={`pill pill-${order.status.toLowerCase()}`}>{purchaseOrderStatusLabel(order.status)}</span>
              </li>
            ))}
          </ul>
          {selected ? (
            <>
              <p className="po-detail-status">{orders.find((order) => order.id === selected)?.po_number} · {purchaseOrderStatusLabel(orders.find((order) => order.id === selected)?.status || "")}</p>
              <form className="scanrow" onSubmit={(event) => { event.preventDefault(); void run({ action: "receive", purchase_order_id: selected, code: receiveCode, qty: 1 }); setReceiveCode(""); }}>
                <input value={receiveCode} onChange={(event) => setReceiveCode(event.target.value)} placeholder="Scan arriving ISBN to receive" />
                <button className="btn primary" type="submit">Receive scan</button>
              </form>
              <div className="toolbar">
                <input value={isbn} onChange={(event) => setIsbn(event.target.value)} placeholder="ISBN-13 or SKU" />
                <input value={qty} onChange={(event) => setQty(event.target.value)} style={{ width: 70 }} />
                <input value={listPrice} onChange={(event) => setListPrice(event.target.value)} placeholder="List price" style={{ width: 110 }} />
                <button className="btn" type="button" onClick={() => void run({ action: "add-line", purchase_order_id: selected, isbn_13: isbn, description: isbn, qty_ordered: Number(qty), unit_list_cents: listPrice ? Math.round(Number(listPrice) * 100) : null })}>Add line</button>
              </div>
              <div className="toolbar po-actions">
                <button className="btn primary" type="button" disabled={orders.find((order) => order.id === selected)?.status !== "DRAFT" && orders.find((order) => order.id === selected)?.status !== "PENDING_APPROVAL"} onClick={() => void run({ action: "approve", purchase_order_id: selected })}>Approve</button>
                <button className="btn" type="button" onClick={() => void run({ action: "submit", purchase_order_id: selected })}>Mark submitted</button>
                <a className="btn secondary" href={`/api/export/ingram?${storeQuery}&po=${selected}`}>Ingram CSV</a>
              </div>
              <table className="po-line-table">
                <thead><tr><th>Line</th><th title="Ordered" aria-label="Ordered">Ord.</th><th title="Received" aria-label="Received">Rcvd.</th><th></th></tr></thead>
                <tbody>
                  {selectedLines.map((line) => (
                    <tr key={line.id}>
                      <td>{line.description}<div className="muted">{line.isbn_13}</div></td>
                      <td>{line.qty_ordered}</td>
                      <td>{line.qty_received}{line.backorder_since ? " · backorder" : ""}</td>
                      <td><button className="btn" type="button" onClick={() => void run({ action: "backorder", line_id: line.id, backorder_action: "HOLD" })}>Hold backorder</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </section>
        <section className="card">
          <h2>Customer requests</h2>
          <div className="fields">
            <label className="field">Customer<input value={customer.customer_name} onChange={(event) => setCustomer({ ...customer, customer_name: event.target.value })} /></label>
            <label className="field">Title<input value={customer.title} onChange={(event) => setCustomer({ ...customer, title: event.target.value })} /></label>
            <label className="field">ISBN-13<input value={customer.isbn_13} onChange={(event) => setCustomer({ ...customer, isbn_13: event.target.value })} /></label>
            <label className="field">Contact
              <select value={customer.preferred_contact} onChange={(event) => setCustomer({ ...customer, preferred_contact: event.target.value })}>
                <option>CALL</option><option>TEXT</option><option>EMAIL</option>
              </select>
            </label>
          </div>
          <button className="btn primary" type="button" onClick={() => {
            api(`/api/wishlists?${storeQuery}`, { method: "POST", body: JSON.stringify(customer) }).then(() => load()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save request."));
          }}>Save request</button>
          {requests.length === 0 ? <p className="muted">No customer requests yet. Save a hold or special order above.</p> : null}
          <ul className="request-list">
            {requests.map((row) => (
              <li key={row.id} className="request-row">
                <div>
                  <strong>{row.customer_name}</strong> · {row.title}{row.is_sample ? " · sample" : ""}
                  <div className="muted">{row.request_id} · {row.preferred_contact}</div>
                </div>
                <span className={`pill pill-${row.status.toLowerCase()}`}>{REQUEST_LABEL[row.status] ?? row.status}</span>
                <button className="btn" type="button" onClick={() => {
                  api(`/api/wishlists?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ id: row.id, status: "NOTIFIED" }) })
                    .then(() => load())
                    .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not mark notified."));
                }}>Mark notified</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className="card" style={{ marginTop: 14 }}>
        <h2>Vendor returns</h2>
        <div className="toolbar">
          <select value={returnForm.vendor_id} onChange={(event) => setReturnForm({ ...returnForm, vendor_id: event.target.value })}>
            {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.vendor_name}</option>)}
          </select>
          <input value={returnForm.isbn_13} onChange={(event) => setReturnForm({ ...returnForm, isbn_13: event.target.value })} placeholder="ISBN" />
          <button className="btn" type="button" onClick={() => {
            api(`/api/returns?${storeQuery}`, { method: "POST", body: JSON.stringify({ ...returnForm, qty: Number(returnForm.qty) }) }).then(() => load()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not log return."));
          }}>Log return</button>
        </div>
        {returns.length === 0 ? <p className="muted">No vendor returns logged yet.</p> : <ul>{returns.map((row) => <li key={row.id}>{row.return_number} · {row.vendor_name} · {row.status} · qty {row.qty}</li>)}</ul>}
      </section>
    </>
  );
}

function SettingsScreen({ storeQuery, boot, onChanged, onError }: { storeQuery: string; boot: Bootstrap; onChanged: () => void; onError: (value: string) => void }) {
  const [tab, setTab] = useState<"store" | "billing" | "locations" | "payments" | "accounting">("store");
  const [form, setForm] = useState({
    display_name: boot.store.display_name,
    address: boot.store.address,
    square_location_name: boot.store.square_location_name,
    square_location_id: boot.square.locationId ?? "",
    square_access_token: "",
    square_webhook_signature_key: "",
    google_books_api_key: "",
    square_environment: (boot.square.environment || "production").toLowerCase() === "sandbox" ? "sandbox" : "production",
    square_tax_name: boot.store.square_tax_name || "Sales Tax",
    tax_rate: (boot.store.tax_rate_bps / 100).toFixed(2),
  });
  const [newStore, setNewStore] = useState({ display_name: "", slug: "", address: "" });
  const [webAddressEdited, setWebAddressEdited] = useState(false);
  const previewAddress = newStore.slug.trim() || storeWebAddressFromName(newStore.display_name) || "your-store";

  return (
    <div className="settings-screen">
      <div className="insights-tabs" role="tablist" aria-label="Store settings sections">
        <button className={tab === "store" ? "active" : ""} type="button" role="tab" aria-selected={tab === "store"} onClick={() => setTab("store")}>Store</button>
        <button className={tab === "billing" ? "active" : ""} type="button" role="tab" aria-selected={tab === "billing"} onClick={() => setTab("billing")}>Plan & Billing</button>
        <button className={tab === "locations" ? "active" : ""} type="button" role="tab" aria-selected={tab === "locations"} onClick={() => setTab("locations")}>Multi-Location & Transfers</button>
        <button className={tab === "payments" ? "active" : ""} type="button" role="tab" aria-selected={tab === "payments"} onClick={() => setTab("payments")}>Payments</button>
        <button className={tab === "accounting" ? "active" : ""} type="button" role="tab" aria-selected={tab === "accounting"} onClick={() => setTab("accounting")}>Accounting</button>
      </div>
      {tab === "billing" ? <PlanBillingScreen storeQuery={storeQuery} onError={onError} /> : null}
      {tab === "locations" ? <MultiLocationScreen storeQuery={storeQuery} currentStoreId={boot.store.id} ownedStores={boot.stores.map((store) => ({ id: store.id, display_name: store.display_name }))} role={boot.role} onError={onError} /> : null}
      {tab === "payments" ? <PaymentsSettingsCard storeQuery={storeQuery} storeId={boot.store.id} role={boot.role} squareEnvironment={boot.square.environment} onError={onError} /> : null}
      {tab === "accounting" ? <AccountingExportScreen storeQuery={storeQuery} role={boot.role} onError={onError} /> : null}
      {tab === "store" ? (
    <div className="grid-2">
      <StoreProfileCard storeQuery={storeQuery} role={boot.role} onChanged={onChanged} onError={onError} />
      <BrandingSettingsCard storeQuery={storeQuery} role={boot.role} onChanged={onChanged} onError={onError} />
      <MobileHardwareSettingsCard storeQuery={storeQuery} role={boot.role} storeId={boot.store.id} storeName={boot.branding?.display_name || boot.store.display_name} storeAddress={boot.store.address} onError={onError} />
      <StaffManagementCard storeQuery={storeQuery} role={boot.role} onError={onError} />
      <WebsiteSocialsCard storeQuery={storeQuery} onError={onError} />
      <PartnerLinksCard storeQuery={storeQuery} role={boot.role} onError={onError} />
      <IntegrationsCutoverCard storeQuery={storeQuery} role={boot.role} onError={onError} />
      <section className="card">
        <h2>Store and Square</h2>
        <p className="muted">The app runs without Square credentials. CSV export stays available. Tokens are stored on the server and never shown back in full.</p>
        <div className="fields">
          <label className="field">Store name<input value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} /></label>
          <label className="field span">Address<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
          <label className="field">Square location name<input value={form.square_location_name} onChange={(event) => setForm({ ...form, square_location_name: event.target.value })} /></label>
          <label className="field">Square location ID<input value={form.square_location_id} onChange={(event) => setForm({ ...form, square_location_id: event.target.value })} /></label>
          <label className="field">Square tax name<input value={form.square_tax_name} onChange={(event) => setForm({ ...form, square_tax_name: event.target.value })} /></label>
          <label className="field">Tax rate %<input value={form.tax_rate} onChange={(event) => setForm({ ...form, tax_rate: event.target.value })} /></label>
          <label className="field span">Square access token<input type="password" value={form.square_access_token} onChange={(event) => setForm({ ...form, square_access_token: event.target.value })} placeholder={boot.square.tokenHint ?? "Paste token to connect"} /></label>
          <label className="field span">Webhook signature key<input type="password" value={form.square_webhook_signature_key} onChange={(event) => setForm({ ...form, square_webhook_signature_key: event.target.value })} /></label>
          <label className="field span">Google Books API key<input type="password" value={form.google_books_api_key} onChange={(event) => setForm({ ...form, google_books_api_key: event.target.value })} /></label>
          <label className="field">Square environment
            <select value={form.square_environment} onChange={(event) => setForm({ ...form, square_environment: event.target.value })}>
              <option value="production">Production</option>
              <option value="sandbox">Sandbox</option>
            </select>
          </label>
        </div>
        <button className="btn primary" type="button" onClick={() => {
          api(`/api/settings?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ ...form, tax_rate_bps: Math.round(Number(form.tax_rate) * 100) }) }).then(() => onChanged()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save settings."));
        }}>Save settings</button>
        <button className="btn" type="button" onClick={() => {
          api<{ detail: string }>(`/api/square/match-catalog?${storeQuery}`, { method: "POST", body: "{}" })
            .then((data) => onError(data.detail))
            .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not match Square items."));
        }}>Match Square items</button>
        <p className="muted">Match Square items links a CypressBound item to Square when the SKU or name is the same. For one item, paste the Square item code on Edit item.</p>
        <p className="muted">Billing stays on the web. The phone layout is a companion for floor work.</p>
        <hr className="settings-divider" />
        <button className="btn" type="button" onClick={() => {
          csrfFetch(`/api/v1/account/deletion`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-store-id": boot.store.id, "idempotency-key": crypto.randomUUID() },
            body: JSON.stringify({ confirm: true }),
          }).then(async (response) => {
            const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
            if (!response.ok) throw new Error(payload.error?.message || "Could not request account deletion.");
            onError("Account deletion requested. The store records stay with the shop.");
          }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not request account deletion."));
        }}>Delete my account</button>
        <p className="muted"><a href="/account-deletion">Account deletion information</a></p>
      </section>
      <section className="card">
        <h2>Add another store</h2>
        <p className="muted">Each store keeps its own inventory, trade-ins, purchase orders, and customer requests.</p>
        <div className="fields">
          <label className="field">Name<input value={newStore.display_name} onChange={(event) => {
            const display_name = event.target.value;
            setNewStore((current) => ({
              ...current,
              display_name,
              slug: webAddressEdited ? current.slug : storeWebAddressFromName(display_name),
            }));
          }} /></label>
          <label className="field">Store web address (optional)
            <input
              value={newStore.slug}
              onChange={(event) => {
                setWebAddressEdited(true);
                setNewStore({ ...newStore, slug: event.target.value });
              }}
              placeholder="second-store"
            />
          </label>
          <p className="muted span web-address-preview">cypressbound.com/s/{previewAddress}</p>
          <label className="field span">Address<input value={newStore.address} onChange={(event) => setNewStore({ ...newStore, address: event.target.value })} /></label>
        </div>
        <button className="btn" type="button" onClick={() => {
          api(`/api/stores?${storeQuery}`, { method: "POST", body: JSON.stringify(newStore) }).then(() => onChanged()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not add store."));
        }}>Add store</button>
      </section>
    </div>
      ) : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
