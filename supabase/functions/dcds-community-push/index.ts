import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const ALLOWED_ORIGINS = new Set([
  "https://dechampions03-leader.github.io",
  "https://dcds-dev-auth-preview.pages.dev",
  "https://feature-dcds-call-and-chat-s.dcds-dev-auth-preview.pages.dev",
  "http://localhost",
  "http://localhost:5173",
  "https://localhost",
  "capacitor://localhost",
]);

const TABLE = "dcds_community_push_subscriptions";
const APP_BASE_URL = Deno.env.get("DCDS_APP_BASE_URL")
  || "https://dechampions03-leader.github.io/De_Champions_Digital_Service/";
const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin && ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://dechampions03-leader.github.io";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function respond(req: Request, body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req.headers.get("Origin")), ...JSON_HEADERS },
  });
}

function cleanText(value: unknown, max = 500): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function cleanSecretInput(value: string, labels: RegExp, jsonField: string): string {
  let source = String(value || "").trim();
  if (source.startsWith("{") && source.endsWith("}")) {
    try {
      const parsed = JSON.parse(source);
      source = String(parsed[jsonField] ?? (jsonField === "publicKey" ? parsed.DCDS_WEBPUSH_PUBLIC_KEY : parsed.DCDS_WEBPUSH_PRIVATE_KEY) ?? source);
    } catch (_) {}
  }
  source = source.replace(labels, "");
  source = source.replace(/^["']|["']$/g, "").trim();
  return source.replaceAll("\\r\\n", "").replaceAll("\\n", "").replaceAll("\\r", "");
}

function decodeBase64KeyBytes(value: string): Uint8Array {
  const compact = String(value || "").replace(/\s+/g, "");
  if (!compact || !/^[A-Za-z0-9+/_=-]+$/.test(compact)) {
    throw new Error("The configured VAPID key contains unsupported characters or an unrecognized format.");
  }
  const base64 = compact.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/g, "");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function encodeBase64UrlKey(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeVapidPublicKey(value: string): Uint8Array {
  let source = cleanSecretInput(
    value,
    /^(?:(?:DCDS_WEBPUSH_)?(?:VAPID(?:_|\\s+))?PUBLIC(?:_SERVER)?(?:\s+|_)KEY)(?:\s*\([^)]*\))?\s*[:=]\s*/i,
    "publicKey",
  );
  const pem = source.match(/-----BEGIN (?:PUBLIC KEY|EC PUBLIC KEY)-----([\s\S]*?)-----END (?:PUBLIC KEY|EC PUBLIC KEY)-----/i);
  let bytes: Uint8Array;
  if (pem) {
    bytes = decodeBase64KeyBytes(pem[1]).slice(-65);
  } else {
    source = source.replace(/^data:[^,]*;base64,/i, "").replace(/^(?:base64url|base64)[:=]/i, "");
    const hex = source.replace(/^0x/i, "");
    if (/^04[0-9a-f]{128}$/i.test(hex)) {
      bytes = Uint8Array.from(hex.match(/../g) || [], (pair) => parseInt(pair, 16));
    } else {
      bytes = decodeBase64KeyBytes(source);
    }
  }
  if (bytes.length !== 65 || bytes[0] !== 4) {
    throw new Error("DCDS_WEBPUSH_PUBLIC_KEY must be a 65-byte uncompressed P-256 Web Push public key.");
  }
  return bytes;
}

function decodeVapidPrivateKey(value: string): Uint8Array {
  let source = cleanSecretInput(
    value,
    /^(?:(?:DCDS_WEBPUSH_)?(?:VAPID(?:_|\\s+))?PRIVATE(?:\s+|_)KEY)(?:\s*\([^)]*\))?\s*[:=]\s*/i,
    "privateKey",
  );
  const pem = source.match(/-----BEGIN (?:PRIVATE KEY|EC PRIVATE KEY)-----([\s\S]*?)-----END (?:PRIVATE KEY|EC PRIVATE KEY)-----/i);
  let bytes: Uint8Array;
  if (pem) {
    const der = decodeBase64KeyBytes(pem[1]);
    let scalar: Uint8Array | null = null;
    // SEC1 ECPrivateKey (also nested inside PKCS#8 PrivateKeyInfo) stores the
    // P-256 private scalar in an OCTET STRING of exactly 32 bytes.
    for (let i = 0; i + 34 <= der.length; i++) {
      if (der[i] === 0x04 && der[i + 1] === 0x20) scalar = der.slice(i + 2, i + 34);
    }
    if (!scalar) throw new Error("DCDS_WEBPUSH_PRIVATE_KEY PEM does not contain a P-256 private scalar.");
    bytes = scalar;
  } else {
    const hex = source.replace(/^0x/i, "");
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      bytes = Uint8Array.from(hex.match(/../g) || [], (pair) => parseInt(pair, 16));
    } else {
      bytes = decodeBase64KeyBytes(source);
    }
  }
  if (bytes.length !== 32) {
    throw new Error("DCDS_WEBPUSH_PRIVATE_KEY must decode to a 32-byte P-256 private key.");
  }
  return bytes;
}

function vapidConfig() {
  const rawPublicKey = Deno.env.get("DCDS_WEBPUSH_PUBLIC_KEY") || "";
  const rawPrivateKey = Deno.env.get("DCDS_WEBPUSH_PRIVATE_KEY") || "";
  const subject = String(Deno.env.get("DCDS_WEBPUSH_SUBJECT") || "").trim().replace(/^["']|["']$/g, "");
  let publicKey = "";
  let privateKey = "";
  let configError = "";
  try {
    if (rawPublicKey) publicKey = encodeBase64UrlKey(decodeVapidPublicKey(rawPublicKey));
    if (rawPrivateKey) privateKey = encodeBase64UrlKey(decodeVapidPrivateKey(rawPrivateKey));
  } catch (error) {
    configError = String((error as Error)?.message || "The Production VAPID keys are invalid.");
  }
  return {
    publicKey, privateKey, subject,
    enabled: !!(publicKey && privateKey && subject && !configError),
    configError,
  };
}

function configureWebPush() {
  const config = vapidConfig();
  if (!config.enabled) throw new Error(config.configError || "Background push is not configured on this DCDS deployment.");
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return config;
}

function communityUrl(roomId: string, callId?: string): string {
  const url = new URL("student-community.html", APP_BASE_URL);
  url.searchParams.set("tab", "chat");
  url.searchParams.set("room", roomId);
  url.searchParams.set("open", "group");
  if (callId) url.searchParams.set("answerCall", callId);
  return url.href;
}

async function sendToUsers(
  service: ReturnType<typeof createClient>,
  userIds: string[],
  payload: Record<string, unknown>,
  urgency: "very-low" | "low" | "normal" | "high",
  ttl: number,
) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (!uniqueIds.length) return { sent: 0, failed: 0, subscriptions: 0 };
  const vapid = vapidConfig();
  if (!vapid.enabled) return { sent: 0, failed: 0, subscriptions: 0, disabled: true };
  configureWebPush();

  const { data: subscriptions, error } = await service
    .from(TABLE)
    .select("id,user_id,endpoint,p256dh,auth,expiration_time")
    .in("user_id", uniqueIds);
  if (error) throw error;

  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];
  await Promise.all((subscriptions || []).map(async (row) => {
    try {
      await webpush.sendNotification({
        endpoint: row.endpoint,
        expirationTime: row.expiration_time,
        keys: { p256dh: row.p256dh, auth: row.auth },
      }, JSON.stringify(payload), { TTL: ttl, urgency });
      sent += 1;
    } catch (error) {
      failed += 1;
      const status = Number((error as { statusCode?: number })?.statusCode || 0);
      if (status === 404 || status === 410) expiredIds.push(row.id);
      else console.warn("DCDS Web Push delivery failed:", status, String(error).slice(0, 300));
    }
  }));

  if (expiredIds.length) {
    const { error: deleteError } = await service.from(TABLE).delete().in("id", expiredIds);
    if (deleteError) console.warn("Expired DCDS push endpoints could not be cleaned up:", deleteError.message);
  }
  return { sent, failed, subscriptions: (subscriptions || []).length };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return respond(req, { success: false, error: "Method not allowed." }, 405);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return respond(req, { success: false, error: "Origin not allowed." }, 403);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    if (!supabaseUrl || !serviceKey) {
      return respond(req, { success: false, error: "DCDS push service is unavailable." }, 503);
    }

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) {
      return respond(req, { success: false, error: "Sign in to continue." }, 401);
    }

    const service = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = authorization.slice(7);
    const { data: authData, error: authError } = await service.auth.getUser(token);
    if (authError || !authData.user) {
      return respond(req, { success: false, error: "Your DCDS session is not valid. Sign in again." }, 401);
    }
    const actor = authData.user;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return respond(req, { success: false, error: "Invalid push request." }, 400);
    }

    const action = cleanText((body as Record<string, unknown>).action, 40);
    const vapid = vapidConfig();

    if (action === "get_public_key") {
      return respond(req, {
        success: true,
        enabled: vapid.enabled,
        publicKey: vapid.enabled ? vapid.publicKey : null,
        message: vapid.enabled ? "Background push is ready." : (vapid.configError || "Web Push keys have not been configured for this deployment yet."),
      });
    }

    if (action === "register") {
      if (!vapid.enabled) return respond(req, { success: false, error: vapid.configError || "DCDS background push has not been configured yet." }, 503);
      const subscription = (body as Record<string, unknown>).subscription as Record<string, unknown> | undefined;
      const keys = subscription?.keys as Record<string, unknown> | undefined;
      const endpoint = cleanText(subscription?.endpoint, 2048);
      const p256dh = cleanText(keys?.p256dh, 256);
      const auth = cleanText(keys?.auth, 256);
      if (!endpoint.startsWith("https://") || p256dh.length < 16 || auth.length < 8) {
        return respond(req, { success: false, error: "The browser returned an incomplete push subscription. Please try enabling alerts again." }, 400);
      }

      const { data: existing, error: existingError } = await service
        .from(TABLE).select("user_id").eq("endpoint", endpoint).maybeSingle();
      if (existingError) throw existingError;
      if (existing && existing.user_id !== actor.id) {
        return respond(req, { success: false, error: "This push endpoint is already linked to a different DCDS account on the server." }, 409);
      }

      const { error: saveError } = await service.from(TABLE).upsert({
        user_id: actor.id,
        endpoint,
        p256dh,
        auth,
        expiration_time: Number.isFinite(Number(subscription?.expirationTime))
          ? Number(subscription?.expirationTime)
          : null,
        user_agent: cleanText(req.headers.get("user-agent"), 500),
        updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (saveError) throw saveError;
      return respond(req, { success: true, registered: true });
    }

    if (action === "unregister") {
      const endpoint = cleanText((body as Record<string, unknown>).endpoint, 2048);
      if (!endpoint.startsWith("https://")) return respond(req, { success: false, error: "Invalid push endpoint." }, 400);
      const { error } = await service.from(TABLE).delete().eq("endpoint", endpoint).eq("user_id", actor.id);
      if (error) throw error;
      return respond(req, { success: true, registered: false });
    }

    if (action !== "message" && action !== "call") {
      return respond(req, { success: false, error: "Unsupported push action." }, 400);
    }

    const adminLookup = await service.from("dcds_admins").select("user_id").eq("user_id", actor.id).maybeSingle();
    if (adminLookup.error) throw adminLookup.error;
    const actorIsAdmin = !!adminLookup.data;

    if (action === "message") {
      const messageId = cleanText((body as Record<string, unknown>).messageId, 64);
      if (!isUuid(messageId)) return respond(req, { success: false, error: "Invalid message reference." }, 400);
      const { data: message, error } = await service.from("dcds_community_messages")
        .select("id,room_id,author_id,status")
        .eq("id", messageId).maybeSingle();
      if (error) throw error;
      if (!message || message.author_id !== actor.id) {
        return respond(req, { success: false, error: "That message is not available to this account." }, 404);
      }
      if (message.status !== "visible") return respond(req, { success: true, skipped: "Message is awaiting moderation." });

      const membership = await service.from("dcds_community_memberships")
        .select("user_id").eq("room_id", message.room_id).eq("user_id", actor.id).eq("status", "active").maybeSingle();
      if (membership.error) throw membership.error;
      if (!membership.data && !actorIsAdmin) return respond(req, { success: false, error: "Active room membership is required." }, 403);

      const recipients = await service.from("dcds_community_memberships")
        .select("user_id").eq("room_id", message.room_id).eq("status", "active").neq("user_id", actor.id);
      if (recipients.error) throw recipients.error;
      const room = await service.from("dcds_community_rooms").select("title").eq("id", message.room_id).maybeSingle();
      const roomTitle = room.data?.title || "your DCDS group";
      const delivery = await sendToUsers(service, (recipients.data || []).map((row) => row.user_id), {
        kind: "message",
        title: "New DCDS group message",
        body: roomTitle + " has a new message.",
        tag: "dcds-message-" + message.id,
        data: {
          kind: "message",
          roomId: message.room_id,
          url: communityUrl(message.room_id),
        },
      }, "normal", 300);
      return respond(req, { success: true, ...delivery });
    }

    const callId = cleanText((body as Record<string, unknown>).callId, 64);
    if (!isUuid(callId)) return respond(req, { success: false, error: "Invalid call reference." }, 400);
    const { data: call, error: callError } = await service.from("dcds_community_calls")
      .select("id,room_id,call_type,status,created_by")
      .eq("id", callId).maybeSingle();
    if (callError) throw callError;
    if (!call || call.status !== "active" || call.created_by !== actor.id || !actorIsAdmin) {
      return respond(req, { success: false, error: "Only the administrator who started an active DCDS group call can notify its members." }, 403);
    }

    const recipients = await service.from("dcds_community_memberships")
      .select("user_id").eq("room_id", call.room_id).eq("status", "active").neq("user_id", actor.id);
    if (recipients.error) throw recipients.error;
    const room = await service.from("dcds_community_rooms").select("title").eq("id", call.room_id).maybeSingle();
    const roomTitle = room.data?.title || "your DCDS group";
    const callType = call.call_type === "video" ? "video" : "voice";
    const delivery = await sendToUsers(service, (recipients.data || []).map((row) => row.user_id), {
      kind: "call",
      title: "Incoming DCDS " + callType + " call",
      body: "Join the live call in " + roomTitle + ".",
      tag: "dcds-call-" + call.id,
      data: {
        kind: "call",
        roomId: call.room_id,
        callId: call.id,
        url: communityUrl(call.room_id),
      },
    }, "high", 90);
    return respond(req, { success: true, ...delivery });
  } catch (error) {
    console.error("DCDS community push request failed:", error);
    return respond(req, {
      success: false,
      error: String(error && (error as Error).message || "The DCDS push service could not complete this request."),
    }, 500);
  }
});
