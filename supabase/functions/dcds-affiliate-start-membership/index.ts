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
    if (!supabaseUrl || !serviceKey || !flutterwaveKey) return respond({ success: false, error: "Affiliate payment configuration is incomplete." }, 503);

    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ success: false, error: "Please sign in first." }, 401);
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ success: false, error: "Your DCDS login session is invalid." }, 401);
    const user = authData.user;
    if (!user.email || (!user.email_confirmed_at && !user.phone_confirmed_at)) {
      return respond({ success: false, error: "Please verify your DCDS contact method before activating affiliate membership." }, 403);
    }

    const { data: profile, error: profileError } = await db.rpc("dcds_affiliate_ensure_account", { p_user_id: user.id });
    if (profileError || !profile?.success) throw new Error(profileError?.message || "Affiliate profile could not be created.");

    if (profile.membership_exempt === true && profile.is_designated_superintendent === true) {
      return respond({ success: true, exempt: true, active: true, message: "Superintendent Admin access is fee-exempt." });
    }
    if (profile.membership_status === "suspended") return respond({ success: false, error: "Affiliate access is suspended. Please contact DCDS support." }, 403);
    if (profile.membership_status === "active" && profile.membership_expires_at && new Date(profile.membership_expires_at).getTime() > Date.now()) {
      return respond({ success: true, active: true, message: "Your affiliate membership is already active." });
    }

    const now = Date.now();
    const { data: pending, error: pendingLookupError } = await db.from("dcds_affiliate_membership_payments")
      .select("id,tx_ref,created_at,status,checkout_url")
      .eq("user_id", user.id).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (pendingLookupError) throw pendingLookupError;

    const payment = pending;
    if (payment) {
      const ageMs = now - new Date(payment.created_at).getTime();
      if (ageMs <= 50 * 60 * 1000 && payment.checkout_url) {
        return respond({ success: true, payment_link: payment.checkout_url, tx_ref: payment.tx_ref, amount: 3000, currency: "NGN", resumed: true });
      }
      // Never assume that an old payment is unpaid. Reconcile the earlier Flutterwave
      // reference before creating another one, to avoid a second charge.
      return respond({
        success: false,
        pending: true,
        error: "A previous membership payment is awaiting reconciliation. Please check your earlier Flutterwave session or contact DCDS support before starting another payment."
      }, 409);
    }
    if (!payment) {
      const txRef = "DCDS-AFF-MEMBERSHIP-" + crypto.randomUUID();
      const { data: created, error: insertError } = await db.from("dcds_affiliate_membership_payments")
        .insert({ user_id: user.id, tx_ref: txRef, amount: 3000, currency: "NGN", status: "pending" })
        .select("id,tx_ref,created_at,status").single();
      if (insertError || !created) throw new Error(insertError?.message || "Unable to create membership payment.");
      payment = created;
    }

    const siteUrl = "https://dechampions03-leader.github.io/De_Champions_Digital_Service";
    const checkout = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: { Authorization: "Bearer " + flutterwaveKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        tx_ref: payment.tx_ref,
        amount: 3000,
        currency: "NGN",
        redirect_url: siteUrl + "/affiliate-dashboard.html?membership_return=1",
        configuration: { session_duration: 60, max_retry_attempt: 3 },
        link_expiration: new Date(Date.now() + 50 * 60 * 1000).toISOString(),
        customer: { email: user.email, name: user.user_metadata?.full_name || user.email },
        meta: { membership_payment_id: payment.id, user_id: user.id, programme: "dcds_affiliate_marketing" },
        customizations: {
          title: "DCDS Affiliate Membership",
          description: "12-month DCDS Affiliate Marketing membership activation",
          logo: siteUrl + "/assets/dcds-splash-icon-v4-192.png",
        },
      }),
    });
    const result = await checkout.json().catch(() => null);
    if (!checkout.ok || result?.status !== "success" || !result?.data?.link) {
      if (checkout.status >= 400 && checkout.status < 500) {
        await db.from("dcds_affiliate_membership_payments").update({ status: "failed", updated_at: new Date().toISOString() })
          .eq("id", payment.id).eq("status", "pending");
      }
      return respond({ success: false, error: result?.message || "Flutterwave could not start membership checkout. Contact DCDS support before retrying.", tx_ref: payment.tx_ref }, 502);
    }

    const { error: linkSaveError } = await db.from("dcds_affiliate_membership_payments")
      .update({ checkout_url: result.data.link, updated_at: new Date().toISOString() })
      .eq("id", payment.id).eq("status", "pending");
    if (linkSaveError) console.warn("Affiliate membership checkout link could not be persisted:", linkSaveError.message);
    return respond({ success: true, payment_link: result.data.link, tx_ref: payment.tx_ref, amount: 3000, currency: "NGN" });
  } catch (error) {
    console.error("DCDS affiliate membership checkout error:", error);
    return respond({ success: false, error: error instanceof Error ? error.message : "Unable to start affiliate membership payment." }, 500);
  }
});
