import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function cleanDisplayName(value: unknown): string {
  if (typeof value !== "string") return "DCDS Student";
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, 120) : "DCDS Student";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return respond(405, { success: false, error: "Method not allowed." });

  const certificateId = new URL(req.url).searchParams.get("id") || "";
  if (!UUID_RE.test(certificateId)) {
    return respond(400, { success: false, error: "A valid certificate reference is required." });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("DCDS_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Certificate verification service configuration is incomplete.");
      return respond(503, { success: false, error: "Certificate verification is temporarily unavailable." });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: certificate, error: certificateError } = await supabase
      .from("certificates")
      .select("id, certificate_number, user_id, course_id, status, issued_at, verified_at, revoked_at")
      .eq("id", certificateId)
      .maybeSingle();

    if (certificateError) {
      console.error("Certificate lookup failed:", certificateError.message);
      return respond(500, { success: false, error: "We could not verify this certificate right now." });
    }
    if (!certificate) {
      return respond(404, { success: false, error: "No DCDS certificate record matches this verification link." });
    }

    const [courseResult, userResult] = await Promise.all([
      supabase.from("courses").select("title").eq("id", certificate.course_id).maybeSingle(),
      supabase.auth.admin.getUserById(certificate.user_id),
    ]);

    if (courseResult.error) {
      console.error("Certificate course lookup failed:", courseResult.error.message);
      return respond(500, { success: false, error: "We could not load the course record for this certificate." });
    }

    const metadata = userResult.data?.user?.user_metadata || {};
    const candidateName = metadata.full_name || metadata.name || metadata.display_name;
    const status = certificate.status === "revoked"
      ? "revoked"
      : certificate.status === "admin_verified"
        ? "admin_verified"
        : "issued";

    return respond(200, {
      success: true,
      certificate: {
        certificate_number: certificate.certificate_number,
        student_name: cleanDisplayName(candidateName),
        course_title: courseResult.data?.title || "DCDS Course",
        issued_at: certificate.issued_at,
        verified_at: certificate.verified_at,
        status,
        valid: status !== "revoked",
      },
    });
  } catch (error) {
    console.error("Public certificate verification failed:", error instanceof Error ? error.message : "Unknown error");
    return respond(500, { success: false, error: "Certificate verification is temporarily unavailable." });
  }
});
