import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://dechampions03-leader.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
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
    if (!supabaseUrl || !serviceKey) return respond({ success: false, error: "Affiliate tracking is not configured." }, 503);

    const body = await req.json().catch(() => null);
    const affiliateCode = typeof body?.affiliate_code === "string" ? body.affiliate_code.trim().toUpperCase() : "";
    const courseSlug = typeof body?.course_slug === "string" ? body.course_slug.trim() : "";
    const visitorId = typeof body?.visitor_id === "string" ? body.visitor_id.trim() : "";

    if (!/^DCDS-[A-Z0-9]{10}$/.test(affiliateCode) ||
        !/^[a-z0-9-]{2,100}$/.test(courseSlug) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId)) {
      return respond({ success: false, error: "This affiliate course link is invalid." }, 400);
    }

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await db.rpc("dcds_affiliate_track_click", {
      p_affiliate_code: affiliateCode,
      p_course_slug: courseSlug,
      p_visitor_id: visitorId,
    });
    if (error || !data?.success || !data?.click_id) {
      return respond({ success: false, error: "This affiliate link is expired or the affiliate membership is not active." }, 403);
    }
    return respond({ success: true, click_id: data.click_id, course_id: data.course_id, course_slug: data.course_slug, expires_at: data.expires_at });
  } catch (error) {
    console.error("DCDS affiliate click tracking failed:", error);
    return respond({ success: false, error: "Affiliate click tracking is temporarily unavailable." }, 500);
  }
});
