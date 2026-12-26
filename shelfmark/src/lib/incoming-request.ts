// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { cookies, headers } from "next/headers";

export async function incomingRequest(path = "/"): Promise<Request> {
  const headerList = await headers();
  const cookieStore = await cookies();
  const bag = new Headers();
  headerList.forEach((value, key) => {
    bag.set(key, value);
  });
  const cookieHeader = cookieStore.getAll().map((item) => `${item.name}=${item.value}`).join("; ");
  if (cookieHeader) bag.set("cookie", cookieHeader);
  const host = headerList.get("x-forwarded-host") || headerList.get("host") || "127.0.0.1";
  const proto = headerList.get("x-forwarded-proto") || "http";
  return new Request(`${proto}://${host}${path}`, { headers: bag });
}
