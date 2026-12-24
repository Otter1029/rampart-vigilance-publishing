// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

export function PartnerOrderButtons({ storeQuery }: { storeQuery: string }) {
  const [bookshop, setBookshop] = useState("");
  const [libro, setLibro] = useState("");

  useEffect(() => {
    csrfFetch(`/api/wholesale/settings?${storeQuery}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { partners?: { bookshopOrgUrl?: string | null; libroFmUrl?: string | null } }) => {
        setBookshop(data.partners?.bookshopOrgUrl || "");
        setLibro(data.partners?.libroFmUrl || "");
      })
      .catch(() => undefined);
  }, [storeQuery]);

  if (!bookshop && !libro) return null;

  return (
    <div className="partner-order-buttons">
      {bookshop ? <a className="btn" href={bookshop} target="_blank" rel="noopener noreferrer">Order online via Bookshop.org</a> : null}
      {libro ? <a className="btn" href={libro} target="_blank" rel="noopener noreferrer">Listen via Libro.fm</a> : null}
    </div>
  );
}
