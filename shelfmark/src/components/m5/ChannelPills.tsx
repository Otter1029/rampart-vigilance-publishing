// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

export type ChannelPill = { label: string; url: string };

export function ChannelPills({ channels }: { channels: ChannelPill[] }) {
  if (channels.length === 0) return null;
  return (
    <div className="channel-pills">
      {channels.map((channel) => (
        <a key={`${channel.label}-${channel.url}`} href={channel.url} target="_blank" rel="noopener noreferrer">
          {channel.label}
        </a>
      ))}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
