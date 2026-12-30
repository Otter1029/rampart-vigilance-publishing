// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { ChannelPills, type ChannelPill } from "./ChannelPills";

export function QuickLaunchDrawer({
  open,
  storeQuery,
  onClose,
  onError,
}: {
  open: boolean;
  storeQuery: string;
  onClose: () => void;
  onError: (value: string) => void;
}) {
  const [channels, setChannels] = useState<ChannelPill[]>([]);

  useEffect(() => {
    if (!open) return;
    csrfFetch(`/api/channels?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { channels?: Array<ChannelPill & { is_enabled: boolean; is_public: boolean }> }) => {
        setChannels((data.channels ?? []).filter((channel) => channel.is_enabled).map((channel) => ({ label: channel.label, url: channel.url })));
      })
      .catch(() => onError("Could not load website and social links."));
  }, [open, storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(event) => event.stopPropagation()}>
        <h2>Counter Quick-Launch Links</h2>
        <p className="muted">Open the store website and public social profiles in a new tab. Links stay https only.</p>
        {channels.length === 0 ? <p className="muted">No enabled links yet. Add them in Store settings.</p> : <ChannelPills channels={channels} />}
        <button className="btn" type="button" onClick={onClose}>Close</button>
      </aside>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
