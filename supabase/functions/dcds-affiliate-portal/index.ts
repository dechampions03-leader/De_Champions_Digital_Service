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
    if (origin && origin !== "https://dechampions03-leader.github.io") {
      return respond({ success: false, error: "Origin not allowed." }, 403);
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("DCDS_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return respond({ success: false, error: "Affiliate service is not configured." }, 503);
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ success: false, error: "Please sign in to your DCDS account." }, 401);

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ success: false, error: "Your DCDS login session is invalid." }, 401);
    const user = authData.user;
    if (!user.email || (!user.email_confirmed_at && !user.phone_confirmed_at)) {
      return respond({ success: false, error: "Please verify your DCDS email address or mobile number first." }, 403);
    }

    let requestBody: Record<string, unknown> = {};
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) requestBody = parsed;
    } catch { /* Dashboard loads may have an empty POST body. */ }

    if (requestBody.action === "update_public_profile") {
      const displayName = typeof requestBody.display_name === "string" ? requestBody.display_name.trim() : "";
      const visible = requestBody.leaderboard_visible;
      if (displayName && (!/^[A-Za-z][A-Za-z0-9 _.-]{2,23}$/.test(displayName) || displayName.length > 24)) {
        return respond({ success: false, error: "Use a public display name of 3–24 letters, numbers, spaces, dots, dashes or underscores. It must begin with a letter." }, 400);
      }
      if (typeof visible !== "boolean") {
        return respond({ success: false, error: "Choose whether your affiliate profile appears on the Stars League leaderboard." }, 400);
      }
      const { data: updated, error: updateError } = await db.from("dcds_affiliate_profiles")
        .update({ public_display_name: displayName || null, leaderboard_visible: visible, updated_at: new Date().toISOString() })
        .eq("user_id", user.id)
        .select("public_display_name,leaderboard_visible,commission_rate")
        .single();
      if (updateError) return respond({ success: false, error: "Your Stars League profile settings could not be saved." }, 500);
      return respond({ success: true, public_profile: updated });
    }

    const { data: profile, error: profileError } = await db.rpc("dcds_affiliate_ensure_account", { p_user_id: user.id });
    if (profileError || !profile?.success) {
      console.error("DCDS affiliate profile initialisation failed:", profileError?.message);
      return respond({ success: false, error: "We could not initialise your affiliate profile. Please try again." }, 500);
    }

    const [courseResult, clickResult, commissionResult, paymentResult, starsResult, profileDetails] = await Promise.all([
      db.from("courses").select("id,slug,title,price,currency").order("title", { ascending: true }),
      db.from("dcds_affiliate_clicks").select("id,course_id,created_at,expires_at,converted_order_id")
        .eq("affiliate_user_id", user.id).order("created_at", { ascending: false }).limit(1000),
      db.from("dcds_affiliate_commissions").select("id,order_id,course_id,gross_amount,affiliate_commission,dcds_share,commission_rate,dcds_rate,currency,status,created_at")
        .eq("affiliate_user_id", user.id).order("created_at", { ascending: false }).limit(500),
      db.from("dcds_affiliate_membership_payments").select("id,tx_ref,amount,currency,status,created_at,paid_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(20),
      db.rpc("dcds_affiliate_get_stars_league", { p_user_id: user.id }),
      db.from("dcds_affiliate_profiles").select("commission_rate,public_display_name,leaderboard_visible,supreme_championship_count")
        .eq("user_id", user.id).single(),
    ]);
    const firstError = courseResult.error || clickResult.error || commissionResult.error || paymentResult.error || starsResult.error || profileDetails.error;
    if (firstError) {
      console.error("DCDS affiliate portal data load failed:", firstError.message);
      return respond({ success: false, error: "Your affiliate data could not be loaded. Please refresh." }, 500);
    }

    return respond({
      success: true,
      profile: { ...profile, ...(profileDetails.data || {}) },
      stars_league: starsResult.data,
      courses: courseResult.data || [],
      clicks: clickResult.data || [],
      commissions: commissionResult.data || [],
      membership_payments: paymentResult.data || [],
      account: { id: user.id, email: user.email, name: user.user_metadata?.full_name || user.user_metadata?.name || "" },
    });
  } catch (error) {
    console.error("DCDS affiliate portal error:", error);
    return respond({ success: false, error: "Unable to open the DCDS Affiliate Portal right now." }, 500);
  }
});
