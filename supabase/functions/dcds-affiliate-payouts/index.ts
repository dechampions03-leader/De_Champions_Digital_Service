import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://dechampions03-leader.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const serviceKey = () => Deno.env.get("DCDS_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const cleanText = (value: unknown, max = 300) => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const valueText = String(value).trim();
  if (!valueText || valueText.length > max || /[\u0000-\u001f\u007f]/.test(valueText)) return null;
  return valueText;
};
function decodeHex(value: string): ArrayBuffer {
  const normalized = String(value || "").replace(/\s/g, "");
  if (!/^[0-9a-fA-F]{64}$/.test(normalized)) throw new Error("Secure bank-account storage is not configured.");
  const buffer = new ArrayBuffer(32);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  return buffer;
}
async function encryptPayload(value: Record<string, string>, keyHex: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", decodeHex(keyHex), { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(encrypted), iv.length);
  return btoa(String.fromCharCode(...combined));
}
async function decryptPayload(value: string, keyHex: string): Promise<Record<string, string>> {
  const raw = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  if (raw.length < 29) throw new Error("Stored bank-account ciphertext is invalid.");
  const key = await crypto.subtle.importKey("raw", decodeHex(keyHex), { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, key, raw.slice(12));
  const parsed = JSON.parse(new TextDecoder().decode(plain));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Stored bank-account payload is invalid.");
  return parsed as Record<string, string>;
}
async function flutterwave(path: string, method = "GET", body?: Record<string, unknown>) {
  const secret = Deno.env.get("FLW_SECRET_KEY");
  if (!secret) throw new Error("Bank verification is temporarily unavailable.");
  const response = await fetch("https://api.flutterwave.com/v3" + path, {
    method,
    headers: { Authorization: "Bearer " + secret, Accept: "application/json", "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: Record<string, unknown>;
  try { payload = await response.json(); }
  catch { throw new Error("The bank verification provider returned an unreadable response."); }
  if (!response.ok || payload.status !== "success") {
    throw new Error(cleanText(payload.message, 220) || "The bank verification provider could not complete this request.");
  }
  return payload;
}
async function isSuperintendentAdmin(db: any, userId: string): Promise<boolean> {
  const [owner, admin, membership, auth] = await Promise.all([
    db.from("dcds_verified_owner_identities").select("user_id,is_active").eq("user_id", userId).eq("is_active", true).maybeSingle(),
    db.from("admin_users").select("role").eq("user_id", userId).maybeSingle(),
    db.from("dcds_admins").select("user_id").eq("user_id", userId).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ]);
  if (owner.error || admin.error || membership.error || auth.error) {
    throw new Error("Superintendent Admin identity could not be verified.");
  }
  const verifiedContact = Boolean(auth.data.user?.email_confirmed_at || auth.data.user?.phone_confirmed_at);
  return Boolean(owner.data && admin.data?.role === "super_admin" && membership.data && verifiedContact);
}
async function getAuth(req: Request) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) throw new Error("Affiliate withdrawal service is not configured.");
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return { response: respond({ success: false, error: "Please sign in to your DCDS account." }, 401) } as const;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.getUser(authorization.slice(7));
  if (error || !data.user) return { response: respond({ success: false, error: "Your DCDS login session is invalid." }, 401) } as const;
  if (!data.user.email_confirmed_at && !data.user.phone_confirmed_at) {
    return { response: respond({ success: false, error: "Verify your DCDS email address or mobile number before continuing." }, 403) } as const;
  }
  return { db, user: data.user } as const;
}
async function bankList() {
  const result = await flutterwave("/banks/NG?include_provider_type=1");
  const rows = Array.isArray(result.data) ? result.data as Array<Record<string, unknown>> : [];
  const banks = rows.map(row => ({
    code: cleanText(row.code, 10),
    name: cleanText(row.name, 120),
  })).filter((row): row is { code: string; name: string } => Boolean(row.code && row.name));
  return banks.sort((a, b) => a.name.localeCompare(b.name));
}
async function dashboard(db: any, userId: string) {
  const [accountResult, withdrawalResult, commissionResult, clickResult, admin] = await Promise.all([
    db.from("dcds_affiliate_payout_accounts")
      .select("id,bank_code,bank_name,account_name,account_number_last4,verification_status,verified_at,updated_at")
      .eq("user_id", userId).maybeSingle(),
    db.from("dcds_affiliate_withdrawals")
      .select("id,amount,currency,status,transfer_reference,admin_note,requested_at,processed_at")
      .eq("user_id", userId).order("requested_at", { ascending: false }).limit(100),
    db.from("dcds_affiliate_commissions")
      .select("id,order_id,affiliate_commission,currency,status")
      .eq("affiliate_user_id", userId).limit(5000),
    db.from("dcds_affiliate_clicks")
      .select("visitor_id,course_id,converted_order_id,created_at")
      .eq("affiliate_user_id", userId).order("created_at", { ascending: false }).limit(5000),
    isSuperintendentAdmin(db, userId),
  ]);
  const error = accountResult.error || withdrawalResult.error || commissionResult.error || clickResult.error;
  if (error) throw new Error("Affiliate earnings and withdrawal information could not be loaded.");
  const commissions = commissionResult.data || [];
  const ids = commissions.map((item: any) => item.id);
  let allocations: Array<{ commission_id: string; amount: number | string; status: string }> = [];
  if (ids.length) {
    const allocationResult = await db.from("dcds_affiliate_withdrawal_allocations")
      .select("commission_id,amount,status").in("commission_id", ids);
    if (allocationResult.error) throw new Error("Affiliate commission reservations could not be loaded.");
    allocations = allocationResult.data || [];
  }
  const allocated = new Map<string, number>();
  let reserved = 0;
  let paidFromAllocations = 0;
  for (const row of allocations) {
    const status = String(row.status);
    if (status === "reserved" || status === "paid") {
      allocated.set(row.commission_id, (allocated.get(row.commission_id) || 0) + Number(row.amount));
    }
    if (status === "reserved") reserved += Number(row.amount);
    if (status === "paid") paidFromAllocations += Number(row.amount);
  }
  const valid = commissions.filter((row: any) => row.status !== "reversed");
  const ngnEarned = valid.filter((row: any) => row.currency === "NGN")
    .reduce((sum: number, row: any) => sum + Number(row.affiliate_commission), 0);
  const available = commissions.filter((row: any) =>
    row.currency === "NGN" && ["pending", "approved", "available"].includes(row.status))
    .reduce((sum: number, row: any) =>
      sum + Math.max(Number(row.affiliate_commission) - (allocated.get(row.id) || 0), 0), 0);
  const requests = withdrawalResult.data || [];
  const paidWithdrawals = requests.filter((row: any) => row.status === "paid")
    .reduce((sum: number, row: any) => sum + Number(row.amount), 0);
  const openWithdrawals = requests.filter((row: any) =>
    ["requested", "approved", "manual_review"].includes(row.status))
    .reduce((sum: number, row: any) => sum + Number(row.amount), 0);
  const uniqueVisitors = new Set((clickResult.data || []).map((row: any) => row.visitor_id)).size;
  const validPaidOrders = new Set((commissions || [])
    .filter((row: any) => row.status !== "reversed")
    .map((row: any) => row.order_id).filter(Boolean));
  const convertedVisitors = new Set((clickResult.data || [])
    .filter((row: any) => row.converted_order_id && validPaidOrders.has(row.converted_order_id))
    .map((row: any) => row.visitor_id)).size;

  let adminRequests: Array<Record<string, unknown>> = [];
  if (admin) {
    const { data: queue, error: queueError } = await db.from("dcds_affiliate_withdrawals")
      .select("id,user_id,payout_account_id,amount,currency,status,transfer_reference,admin_note,requested_at")
      .in("status", ["requested", "approved", "manual_review"])
      .order("requested_at", { ascending: true }).limit(100);
    if (queueError) throw new Error("Affiliate withdrawal review queue could not be loaded.");
    const accountIds = [...new Set((queue || []).map((row: any) => row.payout_account_id))];
    const userIds = [...new Set((queue || []).map((row: any) => row.user_id))];
    const [accountsResult, profilesResult] = await Promise.all([
      accountIds.length ? db.from("dcds_affiliate_payout_accounts")
        .select("id,user_id,bank_name,account_name,account_number_last4,account_number_ciphertext,bank_code")
        .in("id", accountIds) : Promise.resolve({ data: [], error: null }),
      userIds.length ? db.from("dcds_affiliate_profiles")
        .select("user_id,affiliate_code").in("user_id", userIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (accountsResult.error || profilesResult.error) throw new Error("Affiliate payout account information could not be loaded.");
    const key = Deno.env.get("DCDS_PAYOUT_ENCRYPTION_KEY") || "";
    const accountMap = new Map((accountsResult.data || []).map((row: any) => [row.id, row]));
    const profileMap = new Map((profilesResult.data || []).map((row: any) => [row.user_id, row]));
    adminRequests = await Promise.all((queue || []).map(async (row: any) => {
      const acct: any = accountMap.get(row.payout_account_id);
      let accountNumber = "";
      if (acct?.account_number_ciphertext && key) {
        const details = await decryptPayload(acct.account_number_ciphertext, key);
        accountNumber = details.account_number || "";
      }
      const profile: any = profileMap.get(row.user_id);
      return {
        ...row,
        affiliate_code: profile?.affiliate_code || "DCDS Affiliate",
        account: acct ? {
          bank_name: acct.bank_name,
          account_name: acct.account_name,
          account_number_last4: acct.account_number_last4,
          account_number: accountNumber,
          bank_code: acct.bank_code,
        } : null,
      };
    }));
  }

  return {
    success: true,
    minimum_withdrawal: 20000,
    currency: "NGN",
    payout_mode: "manual_admin_review",
    bank_account: accountResult.data,
    withdrawals: requests,
    balances: {
      total_earned_ngn: Math.round(ngnEarned * 100) / 100,
      available_ngn: Math.round(available * 100) / 100,
      reserved_ngn: Math.round(reserved * 100) / 100,
      paid_ngn: Math.round(Math.max(paidWithdrawals, paidFromAllocations) * 100) / 100,
      in_review_ngn: Math.round(openWithdrawals * 100) / 100,
      non_ngn_commission_count: valid.filter((row: any) => row.currency !== "NGN").length,
    },
    referrals: {
      clicks: (clickResult.data || []).length,
      unique_visitors: uniqueVisitors,
      converted_visitors: convertedVisitors,
    },
    is_superintendent_admin: admin,
    admin_withdrawals: adminRequests,
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ success: false, error: "Method not allowed." }, 405);
  try {
    const origin = req.headers.get("Origin");
    if (origin && origin !== "https://dechampions03-leader.github.io") return respond({ success: false, error: "Origin not allowed." }, 403);
    const auth = await getAuth(req);
    if ("response" in auth) return auth.response ?? respond({ success: false, error: "Please sign in to your DCDS account." }, 401);
    const { db, user } = auth;
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return respond({ success: false, error: "Invalid request." }, 400);
    const action = String(body.action || "dashboard");

    if (action === "bank_list") {
      return respond({ success: true, banks: await bankList() });
    }
    if (action === "save_bank") {
      const accountNumber = cleanText(body.account_number, 10);
      const bankCode = cleanText(body.bank_code, 10);
      if (!accountNumber || !/^\d{10}$/.test(accountNumber) || !bankCode || !/^\d{2,10}$/.test(bankCode)) {
        return respond({ success: false, error: "Enter a valid 10-digit Nigerian bank account and select a bank." }, 400);
      }
      const { data: profile, error: profileError } = await db.from("dcds_affiliate_profiles")
        .select("membership_status").eq("user_id", user.id).maybeSingle();
      if (profileError || !profile || profile.membership_status === "suspended") {
        return respond({ success: false, error: "An eligible DCDS affiliate profile is required." }, 403);
      }
      const { data: existingRequest, error: requestError } = await db.from("dcds_affiliate_withdrawals")
        .select("id").eq("user_id", user.id).in("status", ["requested", "approved", "manual_review"]).limit(1);
      if (requestError) throw requestError;
      if (existingRequest?.length) return respond({ success: false, error: "Your bank account cannot be changed while a withdrawal is being reviewed." }, 409);

      const banks = await bankList();
      const bank = banks.find((item: any) => item.code === bankCode);
      if (!bank) return respond({ success: false, error: "Select a bank from the official supported-bank list." }, 400);
      const resolved = await flutterwave("/accounts/resolve", "POST", {
        account_number: accountNumber,
        account_bank: bankCode,
      });
      const resolvedData = resolved.data as Record<string, unknown> | undefined;
      const resolvedNumber = cleanText(resolvedData?.account_number, 10);
      const accountName = cleanText(resolvedData?.account_name, 160);
      if (!resolvedNumber || resolvedNumber !== accountNumber || !accountName) {
        return respond({ success: false, error: "The bank account could not be verified. Check the bank and account number." }, 422);
      }
      const key = Deno.env.get("DCDS_PAYOUT_ENCRYPTION_KEY");
      if (!key) return respond({ success: false, error: "Secure bank-account storage is not configured. Please contact DCDS support." }, 503);
      const ciphertext = await encryptPayload({ account_number: accountNumber }, key);
      const { data: saved, error: saveError } = await db.from("dcds_affiliate_payout_accounts").upsert({
        user_id: user.id,
        bank_code: bank.code,
        bank_name: bank.name,
        account_name: accountName,
        account_number_ciphertext: ciphertext,
        account_number_last4: accountNumber.slice(-4),
        verification_status: "verified",
        verified_at: new Date().toISOString(),
        verification_note: "Verified through Flutterwave bank-account resolution.",
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" })
        .select("id,bank_code,bank_name,account_name,account_number_last4,verification_status,verified_at,updated_at")
        .single();
      if (saveError) throw saveError;
      return respond({ success: true, bank_account: saved, message: "Bank account verified and saved securely." });
    }
    if (action === "request_withdrawal") {
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || Math.round(amount * 100) !== amount * 100 || amount < 20000 || amount > 100000000) {
        return respond({ success: false, error: "The minimum withdrawal is ₦20,000. Enter a valid amount with no more than two decimal places." }, 400);
      }
      const { data, error } = await db.rpc("dcds_affiliate_create_withdrawal", {
        p_user_id: user.id,
        p_amount: amount,
      });
      if (error) throw new Error(error.message || "Withdrawal request could not be submitted.");
      return respond(data || { success: false, error: "Withdrawal request could not be submitted." });
    }
    if (action === "admin_action") {
      if (!(await isSuperintendentAdmin(db, user.id))) return respond({ success: false, error: "Only the DCDS Superintendent Admin can review affiliate withdrawals." }, 403);
      const requestId = String(body.withdrawal_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(requestId)) return respond({ success: false, error: "Select a valid affiliate withdrawal request." }, 400);
      const actionStatus = String(body.next_status || "");
      const note = cleanText(body.admin_note, 500);
      if (actionStatus === "rejected" && (!note || note.length < 8)) {
        return respond({ success: false, error: "Enter a clear reason before rejecting this request." }, 400);
      }
      const transferReference = actionStatus === "paid" ? cleanText(body.transfer_reference, 120) : null;
      if (actionStatus === "paid" && !transferReference) {
        return respond({ success: false, error: "Enter the confirmed bank transfer reference after sending the payment." }, 400);
      }
      const { data, error } = await db.rpc("dcds_affiliate_transition_withdrawal", {
        p_withdrawal_id: requestId,
        p_new_status: actionStatus,
        p_actor_user_id: user.id,
        p_transfer_reference: transferReference,
        p_admin_note: note,
      });
      if (error) throw new Error(error.message || "Affiliate withdrawal review could not be saved.");
      return respond(data || { success: false, error: "Affiliate withdrawal review could not be saved." });
    }
    if (action === "dashboard") {
      return respond(await dashboard(db, user.id));
    }
    return respond({ success: false, error: "Unsupported affiliate payout action." }, 400);
  } catch (error) {
    console.error("DCDS affiliate payout service error:", error);
    const message = error instanceof Error ? error.message : "Affiliate payout service is temporarily unavailable.";
    return respond({ success: false, error: message }, 400);
  }
});
