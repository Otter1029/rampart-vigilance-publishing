// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/ui-labels";

type Campaign = {
  id: string;
  title: string;
  status: string;
  goal_cents: number;
  combined_raised_cents: number;
  in_store_raised_cents: number;
  online_pledges_cents: number;
};
type Milestone = { id: string; title: string; threshold_cents: number; unlocked_at: string | null };
type Reward = { code: string; amountCents: number; label: string; coffeeCreditCents: number };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

export function FundraiserScreen({ storeQuery, onError }: { storeQuery: string; onError: (value: string) => void }) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [supporters, setSupporters] = useState(0);
  const [week, setWeek] = useState(0);
  const [amount, setAmount] = useState("50");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [preview, setPreview] = useState<Reward | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pledgeKey = useRef("");

  const load = () => {
    api<{ campaigns: Campaign[]; milestones: Milestone[]; rewardTiers: Reward[]; supporterCount: number; weekCents: number }>(`/api/fundraisers?${storeQuery}`)
      .then((data) => {
        setCampaign(data.campaigns.find((row) => row.status === "ACTIVE") ?? data.campaigns[0] ?? null);
        setMilestones(data.milestones);
        setRewards(data.rewardTiers);
        setSupporters(data.supporterCount);
        setWeek(data.weekCents);
      })
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load the fundraiser."));
  };
  useEffect(() => { load(); }, [storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!campaign) return <section className="card"><p className="muted">No active fundraiser for this store.</p></section>;
  const raised = Number(campaign.combined_raised_cents);
  const pct = Math.min(100, Math.round((raised / campaign.goal_cents) * 1000) / 10);

  return (
    <>
      <section className="card">
        <p className="pill pill-received">Live campaign</p>
        <h2>{campaign.title}</h2>
        <p className="credit-total">{money(raised)} of {money(campaign.goal_cents)} · {pct}%</p>
        <div className="thermo" aria-live="polite"><span style={{ width: `${pct}%`, minWidth: raised > 0 ? 10 : 0 }} /></div>
        <p className="muted">{supporters === 1 ? "1 linked supporter" : `${supporters} linked supporters`} · {money(week)} this week · in-store {money(Number(campaign.in_store_raised_cents))} · online pledges {money(campaign.online_pledges_cents)}</p>
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <h3>Milestones</h3>
        {milestones.map((row) => (
          <p key={row.id}>{row.unlocked_at ? "Unlocked" : "Upcoming"} · {money(row.threshold_cents)} · {row.title}</p>
        ))}
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <h3>Loyalty sync</h3>
        <p>A supporter pledge awards 1 point per dollar, the Founding Supporter badge, a loyalty tier unlock at $50, $100, or $250, and coffee perk credit staged until the coffee bar opens.</p>
        <p>Counter round-ups and in-store contributions raise the live thermometer and refresh milestones.</p>
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <h3>Reward tiers</h3>
        <div className="toolbar">
          {rewards.map((tier) => (
            <button key={tier.code} className="btn" type="button" onClick={() => { setPreview(tier); setAmount(String(tier.amountCents / 100)); }}>{money(tier.amountCents)} {tier.label}</button>
          ))}
        </div>
        {preview ? <p>A {money(preview.amountCents)} pledge grants the Founding Supporter badge, {Math.floor(preview.amountCents / 100)} loyalty points, and {money(preview.coffeeCreditCents)} coffee perk credit staged until the coffee bar opens.</p> : null}
        <div className="fields">
          <label className="field">Supporter name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field">Email<input value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label className="field">Amount ($)<input value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        </div>
        <button className="btn primary" type="button" disabled={busy} onClick={() => {
          if (busy) return;
          if (!pledgeKey.current) pledgeKey.current = crypto.randomUUID();
          setBusy(true);
          api(`/api/fundraisers/${campaign.id}/contributions?${storeQuery}`, {
            method: "POST",
            headers: { "idempotency-key": pledgeKey.current },
            body: JSON.stringify({ source: "PLATFORM_PLEDGE", amount_cents: Math.round(Number(amount) * 100), display_name: name, email }),
          }).then(() => { pledgeKey.current = ""; setNotice("Contribution recorded. Loyalty tier and coffee perk credit update with the pledge."); load(); })
            .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not record the pledge."))
            .finally(() => setBusy(false));
        }}>{busy ? "Recording…" : "Record supporter pledge"}</button>
        {notice ? <div className="banner match">{notice}</div> : null}
      </section>
    </>
  );
}

export function FundraiserCounterStrip({ storeQuery, onOpenCustomer }: { storeQuery: string; onOpenCustomer: () => void }) {
  const [label, setLabel] = useState("Fundraiser");
  const [campaignId, setCampaignId] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const roundKey = useRef("");
  const load = () => {
    csrfFetch(`/api/fundraisers?${storeQuery}`).then((res) => res.json()).then((data: { campaigns?: Campaign[] }) => {
      const active = data.campaigns?.find((row) => row.status === "ACTIVE");
      if (!active) return;
      setCampaignId(active.id);
      const raised = Number(active.combined_raised_cents);
      setLabel(`${active.title}: ${money(raised)} of ${money(active.goal_cents)}`);
    }).catch(() => undefined);
  };
  useEffect(() => { load(); }, [storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!campaignId) return null;
  return (
    <div className="fund-strip">
      <button className="btn" type="button" onClick={() => setOpen((value) => !value)}>{label}</button>
      {open ? (
        <span className="toolbar">
          <button className="btn primary" type="button" disabled={busy} onClick={() => {
            if (busy) return;
            if (!roundKey.current) roundKey.current = crypto.randomUUID();
            setBusy(true);
            csrfFetch(`/api/fundraisers/${campaignId}/round-up?${storeQuery}`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": roundKey.current }, body: JSON.stringify({ round_up_cents: 100 }) })
              .then((response) => { if (response.ok) roundKey.current = ""; load(); })
              .finally(() => setBusy(false));
          }}>{busy ? "Saving…" : "Round up $1"}</button>
          <button className="btn" type="button" onClick={onOpenCustomer}>Redeem donor perk</button>
        </span>
      ) : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
