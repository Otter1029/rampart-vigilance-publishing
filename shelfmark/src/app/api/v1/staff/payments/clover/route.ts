// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import {
  cloverResponseLeaksSecret,
  disconnectCloverDevice,
  listCloverDevices,
  saveCloverDevice,
} from "@/lib/clover-devices";
import { json, readJson, text } from "@/lib/http";
import { CloverRestPayAdapter } from "@/lib/payments";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

function publicDevices(devices: Awaited<ReturnType<typeof listCloverDevices>>) {
  return devices.map((device) => ({
    id: device.id,
    device_label: device.device_label,
    merchant_id: device.merchant_id,
    device_serial: device.device_serial,
    environment: device.environment,
    token_hint: device.token_hint,
    status: device.status,
    last_ping_at: device.last_ping_at,
  }));
}

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const devices = publicDevices(await listCloverDevices(session.storeId));
    const payload = { devices, sandbox: true, live_charges: false };
    if (cloverResponseLeaksSecret(payload)) return json({ error: "Could not load Clover devices." }, 500);
    return json(payload);
  });
}

export async function PUT(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const environment = text(body.environment).toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
    if (environment === "PRODUCTION") {
      return json({ error: "Live Clover charges stay gated until store-owner onboarding and go-live approval.", code: "LIVE_PAYMENTS_GATED" }, 409);
    }
    try {
      const device = await saveCloverDevice({
        storeId: session.storeId,
        deviceLabel: text(body.device_label) || "Counter display",
        merchantId: text(body.merchant_id),
        deviceSerial: text(body.device_serial),
        environment,
        apiToken: text(body.api_token) || undefined,
      });
      if (!device.merchant_id || !device.device_serial) {
        return json({ error: "Enter the Clover merchant ID and device serial." }, 400);
      }
      const payload = { device, sandbox: true, live_charges: false };
      if (cloverResponseLeaksSecret(payload)) return json({ error: "Could not save the Clover device." }, 500);
      return json(payload);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save the Clover device." }, errorStatus(error, 400));
    }
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    try {
      if (text(body.action) === "disconnect") {
        await disconnectCloverDevice(session.storeId, text(body.id));
        return json({ ok: true, devices: publicDevices(await listCloverDevices(session.storeId)) });
      }
      if (text(body.merchant_id) || text(body.device_serial) || text(body.action) === "save") {
        const environment = text(body.environment).toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
        if (environment === "PRODUCTION") {
          return json({ error: "Live Clover charges stay gated until store-owner onboarding and go-live approval.", code: "LIVE_PAYMENTS_GATED" }, 409);
        }
        const device = await saveCloverDevice({
          storeId: session.storeId,
          deviceLabel: text(body.device_label) || "Counter display",
          merchantId: text(body.merchant_id),
          deviceSerial: text(body.device_serial),
          environment,
          apiToken: text(body.api_token) || undefined,
        });
        const payload = { device, sandbox: true, live_charges: false };
        if (cloverResponseLeaksSecret(payload)) return json({ error: "Could not save the Clover device." }, 500);
        return json(payload);
      }
      const ping = await new CloverRestPayAdapter().pingDevice(session.storeId);
      return json({ ...ping, devices: publicDevices(await listCloverDevices(session.storeId)) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not reach the Clover device." }, errorStatus(error, 400));
    }
  });
}
