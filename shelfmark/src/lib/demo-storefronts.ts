// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type DemoTier = "standard" | "premium" | "flagship";

export type DemoTitle = {
  title: string;
  author: string;
  price: string;
  stock: string;
};

export type DemoPick = {
  title: string;
  note: string;
};

export type DemoCollection = {
  name: string;
  titles: string[];
};

export type DemoEvent = {
  name: string;
  when: string;
  detail: string;
};

export type DemoStorefront = {
  key: string;
  name: string;
  tier: DemoTier;
  tierLabel: string;
  location: string;
  hours: string;
  phone: string;
  tagline: string;
  heroImage: string;
  heroAlt: string;
  picks: DemoPick[];
  collections: DemoCollection[];
  events: DemoEvent[];
  club: { name: string; detail: string } | null;
  lounge: { name: string; detail: string } | null;
};

export const DEMO_CATALOG: DemoTitle[] = [
  { title: "Pride and Prejudice", author: "Jane Austen", price: "$12", stock: "On the shelf" },
  { title: "Moby-Dick", author: "Herman Melville", price: "$14", stock: "On the shelf" },
  { title: "Walden", author: "Henry David Thoreau", price: "$11", stock: "Few left" },
  { title: "Jane Eyre", author: "Charlotte Brontë", price: "$13", stock: "On the shelf" },
  { title: "Little Women", author: "Louisa May Alcott", price: "$12", stock: "On the shelf" },
  { title: "Leaves of Grass", author: "Walt Whitman", price: "$10", stock: "Few left" },
  { title: "The Call of the Wild", author: "Jack London", price: "$9", stock: "On the shelf" },
  { title: "Great Expectations", author: "Charles Dickens", price: "$13", stock: "Ask at the counter" },
];

export const DEMO_STORES: DemoStorefront[] = [
  {
    key: "kestrelbend-bookshop",
    name: "Kestrelbend Bookshop",
    tier: "standard",
    tierLabel: "Standard (Normal) Tier",
    location: "412 Maple Street, Pebble Creek, OR 97499",
    hours: "Tue–Sat 10:00 AM – 6:00 PM",
    phone: "(503) 555-0142",
    tagline: "Everyday shelves, handwritten picks, and warm neighborhood browsing.",
    heroImage: "/images/demo-kestrelbend-banner.jpg",
    heroAlt: "Sunlit neighborhood bookshop with wooden shelves and a reading table",
    picks: [
      { title: "Walden", note: "A quiet Saturday read for anyone who wants a slower week." },
      { title: "The Call of the Wild", note: "Hand-sold at the counter for readers who like a short adventure." },
      { title: "Little Women", note: "Our neighborhood copy, with a note tucked in the front cover." },
    ],
    collections: [],
    events: [],
    club: null,
    lounge: null,
  },
  {
    key: "marlowpine-folio",
    name: "Marlowpine Folio & Exchange",
    tier: "premium",
    tierLabel: "Premium (Pro) Tier",
    location: "208 Cedar Avenue, Copper Ridge, CO 80499",
    hours: "Mon–Sat 9:30 AM – 7:00 PM",
    phone: "(303) 555-0178",
    tagline: "Curated hardcovers, fair trade-ins, and reader special orders.",
    heroImage: "/images/demo-marlowpine-banner.jpg",
    heroAlt: "Hardcover reading room with a wooden desk, a brass vase, and mountain light",
    picks: [
      { title: "Jane Eyre", note: "A clothbound favorite for readers who want a lasting shelf copy." },
      { title: "Great Expectations", note: "Set aside for customers who ask for a handsome gift edition." },
    ],
    collections: [
      { name: "Winter hardcovers", titles: ["Jane Eyre", "Great Expectations", "Moby-Dick"] },
      { name: "Short and lasting", titles: ["Walden", "The Call of the Wild", "Leaves of Grass"] },
    ],
    events: [],
    club: null,
    lounge: null,
  },
  {
    key: "briarhollow-commons",
    name: "Briarhollow Literary Commons",
    tier: "flagship",
    tierLabel: "Flagship (Community) Tier",
    location: "115 Millpond Lane, Pinecrest Hollow, VT 05699",
    hours: "Daily 8:00 AM – 8:00 PM",
    phone: "(802) 555-0194",
    tagline: "Where neighbors gather over stories, coffee, and author nights.",
    heroImage: "/images/demo-briarhollow-banner.jpg",
    heroAlt: "Community bookstore lounge with leather chairs, tall shelves, and a coffee counter",
    picks: [
      { title: "Pride and Prejudice", note: "This month's reading-club copy, kept near the front table." },
      { title: "Leaves of Grass", note: "A porch-evening pick for the author-night crowd." },
    ],
    collections: [
      { name: "Club table", titles: ["Pride and Prejudice", "Little Women", "Jane Eyre"] },
      { name: "Evening shelf", titles: ["Leaves of Grass", "Walden", "Moby-Dick"] },
    ],
    events: [
      { name: "Thursday author night", when: "Thursday, 6:30 PM", detail: "A local writer reads, then neighbors stay for questions and tea." },
      { name: "Saturday story hour", when: "Saturday, 10:00 AM", detail: "Picture books and a short craft for families." },
      { name: "Sunday open reading", when: "Sunday, 4:00 PM", detail: "Bring a favorite page and read it aloud if you like." },
    ],
    club: {
      name: "Millpond Reading Club",
      detail: "Neighbors meet on the first Tuesday of each month to talk through one shared book.",
    },
    lounge: {
      name: "Coffee and Reading Lounge",
      detail: "A quiet corner with coffee, deep chairs, and a table kept clear for long afternoons.",
    },
  },
];

export function demoStoreByKey(key: string): DemoStorefront | undefined {
  return DEMO_STORES.find((store) => store.key === key);
}

export function demoTierRank(tier: DemoTier): number {
  if (tier === "flagship") return 3;
  if (tier === "premium") return 2;
  return 1;
}
