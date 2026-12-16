// Sends one push message to one device and says what the phone's push service answered.
// Every refusal is written to the server log (Vercel › Logs, search "push refused"), with the service's
// own reason, so a notification that never arrives can be traced. 404/410 mean the device is gone.
import webpush from "web-push";

export type Device = {id: string; endpoint: string; p256dh: string; auth: string};
export type PushResult = {ok: true} | {ok: false; gone: boolean; status: number; reason: string; service: string};

export function pushService(endpoint: string) {
  const host = endpoint.split("/")[2] ?? "";
  return host.includes("apple") ? "Apple" : host.includes("google") ? "Google" : host.includes("mozilla") ? "Firefox" : host.includes("windows") ? "Microsoft" : host;
}

export async function sendPush(device: Device, payload: unknown, ttl: number): Promise<PushResult> {
  try {
    await webpush.sendNotification({endpoint: device.endpoint, keys: {p256dh: device.p256dh, auth: device.auth}}, JSON.stringify(payload), {TTL: ttl});
    return {ok: true};
  } catch (error) {
    const e = error as {statusCode?: number; body?: string; message?: string};
    const status = e.statusCode ?? 0;
    const reason = (e.body || e.message || "").toString().slice(0, 300);
    const service = pushService(device.endpoint);
    console.error("push refused", {service, status, reason, device: device.id});
    return {ok: false, gone: status === 404 || status === 410, status, reason, service};
  }
}
