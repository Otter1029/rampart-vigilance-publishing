// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export const SETUP_STEPS = [
  { n: 1, name: "Create account" },
  { n: 2, name: "Store details" },
  { n: 3, name: "Hours & sales tax" },
  { n: 4, name: "Invite staff" },
  { n: 5, name: "Connect Square" },
  { n: 6, name: "Add inventory" },
  { n: 7, name: "First sale" },
] as const;

export const STORE_LOOKS = [
  { id: "cypress", label: "Cypress green", primary: "#173B2D", accent: "#C59B27", surface: "#F6F2E8", ink: "#18221D" },
  { id: "warm-gold", label: "Warm gold", primary: "#143628", accent: "#B6862C", surface: "#FAF8F4", ink: "#18221D" },
  { id: "deep-forest", label: "Deep forest", primary: "#143628", accent: "#C59B27", surface: "#F6F2E8", ink: "#18221D" },
] as const;

export const TIME_ZONES = [
  { id: "America/New_York", label: "Eastern time" },
  { id: "America/Chicago", label: "Central time" },
  { id: "America/Denver", label: "Mountain time" },
  { id: "America/Phoenix", label: "Arizona time" },
  { id: "America/Los_Angeles", label: "Pacific time" },
  { id: "America/Anchorage", label: "Alaska time" },
  { id: "Pacific/Honolulu", label: "Hawaii time" },
] as const;

export type DayHours = { open: boolean; start: string; end: string };
export type WeekHours = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", DayHours>;

export const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const DAY_LABELS: Record<(typeof DAY_KEYS)[number], string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export function defaultWeekHours(): WeekHours {
  const weekday: DayHours = { open: true, start: "10:00", end: "17:00" };
  return {
    mon: { ...weekday },
    tue: { ...weekday },
    wed: { ...weekday },
    thu: { ...weekday },
    fri: { ...weekday },
    sat: { ...weekday },
    sun: { open: false, start: "10:00", end: "17:00" },
  };
}

export function composeAddress(input: {
  street: string;
  unit: string;
  city: string;
  region: string;
  postal: string;
}): string {
  const line = [input.street.trim(), input.unit.trim()].filter(Boolean).join(", ");
  return `${line}, ${input.city.trim()}, ${input.region.trim()} ${input.postal.trim()}`.trim();
}

export function hoursText(hours: WeekHours): string {
  return DAY_KEYS.map((day) => {
    const row = hours[day];
    if (!row.open) return `${DAY_LABELS[day]} closed`;
    return `${DAY_LABELS[day]} ${row.start}–${row.end}`;
  }).join(". ");
}
