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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ success: false, error: "Method not allowed." }, 405);
  try {
    const origin = req.headers.get("Origin");
    if (origin && origin !== "https://dechampions03-leader.github.io") return respond({ success: false, error: "Origin not allowed." }, 403);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("DCDS_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const flutterwaveKey = Deno.env.get("FLW_SECRET_KEY");
    if (!supabaseUrl || !serviceKey || !flutterwaveKey) return respond({ success: false, error: "Membership verification is not configured." }, 503);
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ success: false, error: "Please sign in first." }, 401);
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ success: false, error: "Your DCDS login session is invalid." }, 401);
    const body = await req.json().catch(() => ({}));
    const txRef = typeof body?.tx_ref === "string" ? body.tx_ref.trim() : "";
    const transactionId = body?.transaction_id == null ? "" : String(body.transaction_id).trim();
    if (!/^DCDS-AFF-MEMBERSHIP-[0-9a-f-]{36}$/i.test(txRef) || !transactionId) {
      return respond({ success: false, error: "The membership payment reference is incomplete." }, 400);
    }

    const { data: membership, error: membershipError } = await db.from("dcds_affiliate_membership_payments")
      .select("id,user_id,tx_ref,amount,currency,status,provider_transaction_id")
      .eq("user_id", authData.user.id).eq("tx_ref", txRef).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) return respond({ success: false, error: "This membership payment does not belong to your DCDS account." }, 404);
    if (membership.status === "paid") return respond({ success: true, already_processed: true });
    if (membership.status !== "pending") return respond({ success: false, error: "This membership payment is no longer pending." }, 409);

    const verificationResponse = await fetch("https://api.flutterwave.com/v3/transactions/" + encodeURIComponent(transactionId) + "/verify", {
      method: "GET",
      headers: { Authorization: "Bearer " + flutterwaveKey, Accept: "application/json" },
    });
    const verification = await verificationResponse.json().catch(() => null);
    const tx = verification?.data;
    if (!verificationResponse.ok || verification?.status !== "success" || !tx || tx.status !== "successful") {
      return respond({ success: false, pending: true, error: "Flutterwave has not confirmed a successful membership payment yet." }, 409);
    }
    if (String(tx.tx_ref || "") !== txRef ||
        Math.round(Number(tx.amount) * 100) !== 300000 ||
        String(tx.currency || "").toUpperCase() !== "NGN" ||
        String(tx.id || "") !== transactionId) {
      return respond({ success: false, error: "The verified transaction does not match the DCDS affiliate membership invoice." }, 400);
    }

    const { data: result, error: confirmError } = await db.rpc("dcds_affiliate_confirm_membership_payment", {
      p_tx_ref: txRef,
      p_transaction_id: transactionId,
      p_amount: Number(tx.amount),
      p_currency: String(tx.currency).toUpperCase(),
      p_raw_response: verification,
    });
    if (confirmError || !result?.success) throw new Error(confirmError?.message || "Membership activation could not be confirmed.");
    return respond({ success: true, membership_expires_at: result.membership_expires_at });
  } catch (error) {
    console.error("DCDS affiliate membership verification error:", error);
    return respond({ success: false, error: error instanceof Error ? error.message : "Unable to verify membership payment." }, 500);
  }
});
