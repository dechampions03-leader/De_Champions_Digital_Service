const SUPABASE_URL = "https://qxsenflgaweeadvggnyp.supabase.co";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Object-Key, X-File-Size",
  "Access-Control-Expose-Headers": "Content-Length, Content-Type",
  "Access-Control-Max-Age": "86400"
};

const MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf"
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, private" }
  });
}

function validKey(key) {
  if (typeof key !== "string") return false;
  const community = /^[0-9a-f-]{36}\/r2-(avatar|project|credential)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$/i;
  const receipt = /^[0-9a-f-]{36}\/r2-receipt\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$/i;
  return community.test(key) || receipt.test(key);
}

async function verifyUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!apiKey) return { ok: false, status: 503, error: "Worker variable SUPABASE_PUBLISHABLE_KEY is missing." };
  if (!authorization.startsWith("Bearer ")) return { ok: false, status: 401, error: "Please sign in to your DCDS account." };

  let response;
  try {
    response = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: apiKey, Authorization: authorization }
    });
  } catch {
    return { ok: false, status: 503, error: "DCDS account verification is temporarily unavailable." };
  }
  if (!response.ok) return { ok: false, status: 401, error: "Your DCDS session has expired. Sign in again." };

  let user;
  try { user = await response.json(); } catch {
    return { ok: false, status: 401, error: "Could not verify your DCDS account." };
  }
  if (!user || !user.id || !(user.email_confirmed_at || user.phone_confirmed_at)) {
    return { ok: false, status: 403, error: "A verified DCDS account is required." };
  }
  return { ok: true, user, authorization, apiKey };
}

async function isAdmin(auth) {
  try {
    const response = await fetch(SUPABASE_URL + "/rest/v1/rpc/is_dcds_admin", {
      method: "POST",
      headers: {
        apikey: auth.apiKey,
        Authorization: auth.authorization,
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    if (!response.ok) return false;
    return await response.json() === true;
  } catch {
    return false;
  }
}

async function activeCommunityAccess(auth) {
  try {
    const url = new URL(SUPABASE_URL + "/rest/v1/dcds_community_access");
    url.searchParams.set("select", "user_id");
    url.searchParams.set("user_id", "eq." + auth.user.id);
    url.searchParams.set("status", "eq.active");
    url.searchParams.set("limit", "1");
    const response = await fetch(url, {
      headers: { apikey: auth.apiKey, Authorization: auth.authorization }
    });
    if (!response.ok) return false;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

async function rowVisible(auth, table, field, key) {
  try {
    const url = new URL(SUPABASE_URL + "/rest/v1/" + table);
    url.searchParams.set("select", "*");
    url.searchParams.set(field, "eq." + key);
    url.searchParams.set("limit", "1");
    const response = await fetch(url, {
      headers: { apikey: auth.apiKey, Authorization: auth.authorization }
    });
    if (!response.ok) return false;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

async function canReadCommunityFile(auth, key) {
  const parts = key.split("/");
  const ownerId = parts[0];
  const kind = parts[1];

  if (ownerId === auth.user.id) {
    if (kind === "r2-avatar") return rowVisible(auth, "dcds_community_profiles", "avatar_path", key);
    if (kind === "r2-project") return rowVisible(auth, "dcds_community_posts", "attachment_path", key);
    if (kind === "r2-credential") return rowVisible(auth, "dcds_community_credentials", "storage_path", key);
  }

  const admin = await isAdmin(auth);
  if (admin) {
    if (kind === "r2-avatar") return rowVisible(auth, "dcds_community_profiles", "avatar_path", key);
    if (kind === "r2-project") return rowVisible(auth, "dcds_community_posts", "attachment_path", key);
    if (kind === "r2-credential") return rowVisible(auth, "dcds_community_credentials", "storage_path", key);
  }

  if (kind === "r2-avatar") {
    // This RPC only returns directory profiles the signed-in user is allowed to see.
    try {
      const response = await fetch(SUPABASE_URL + "/rest/v1/rpc/dcds_community_directory_profiles", {
        method: "POST",
        headers: {
          apikey: auth.apiKey,
          Authorization: auth.authorization,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ p_limit: 100 })
      });
      if (!response.ok) return false;
      const profiles = await response.json();
      return Array.isArray(profiles) && profiles.some(profile => profile.user_id === ownerId && profile.avatar_path === key);
    } catch {
      return false;
    }
  }

  if (kind === "r2-project") return rowVisible(auth, "dcds_community_posts", "attachment_path", key);
  if (kind === "r2-credential") return rowVisible(auth, "dcds_community_credentials", "storage_path", key);
  return false;
}

function matchesSignature(bytes, mime) {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  if (mime === "application/pdf") return bytes.length >= 5 && String.fromCharCode(...bytes.slice(0,5)) === "%PDF-";
  return false;
}

function uploadPolicy(key, mime, size) {
  const parts = key.split("/");
  const kind = parts[1] === "r2-receipt" ? "receipt" : parts[1];
  const limits = {
    "r2-avatar": 3 * 1024 * 1024,
    "r2-project": 5 * 1024 * 1024,
    "r2-credential": 8 * 1024 * 1024,
    receipt: 8 * 1024 * 1024
  };
  const allowed = {
    "r2-avatar": ["image/jpeg", "image/png", "image/webp"],
    "r2-project": ["image/jpeg", "image/png", "image/webp"],
    "r2-credential": ["application/pdf", "image/jpeg", "image/png"],
    receipt: ["application/pdf", "image/jpeg", "image/png", "image/webp"]
  };
  if (!limits[kind] || !allowed[kind] || !allowed[kind].includes(mime)) return { ok: false, error: "This file type is not allowed for this DCDS private upload." };
  if (!Number.isSafeInteger(size) || size <= 0 || size > limits[kind]) return { ok: false, error: "The file exceeds the allowed size for this private upload." };
  if (MIME_EXTENSIONS[mime] !== key.slice(key.lastIndexOf(".") + 1).toLowerCase()) return { ok: false, error: "The file extension does not match its content type." };
  return { ok: true, kind };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ service: "DCDS Protected Files", status: "online", privateBucketConfigured: Boolean(env.PROTECTED_BUCKET), publishableKeyConfigured: Boolean(env.SUPABASE_PUBLISHABLE_KEY) });
    }
    if (!env.PROTECTED_BUCKET) return json({ success: false, error: "R2 binding PROTECTED_BUCKET is not configured." }, 503);

    const auth = await verifyUser(request, env);
    if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);

    if (url.pathname === "/upload" && request.method === "POST") {
      const key = request.headers.get("X-Object-Key") || "";
      const mime = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
      const size = Number(request.headers.get("X-File-Size") || request.headers.get("Content-Length") || 0);
      if (!validKey(key)) return json({ success: false, error: "Invalid private object path." }, 400);

      const policy = uploadPolicy(key, mime, size);
      if (!policy.ok) return json({ success: false, error: policy.error }, 413);

      const parts = key.split("/");
      if (policy.kind === "receipt") {
        if (!(await isAdmin(auth))) return json({ success: false, error: "Only authorized DCDS administrators can upload payment receipt evidence." }, 403);
      } else {
        if (parts[0] !== auth.user.id) return json({ success: false, error: "You can only upload files to your own private folder." }, 403);
        if (!(await activeCommunityAccess(auth))) return json({ success: false, error: "Active DCDS Community access is required for this upload." }, 403);
      }

      if (!request.body) return json({ success: false, error: "The upload body is empty." }, 400);
      try {
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.length !== size) return json({ success: false, error: "The received file size does not match the upload declaration." }, 400);
        if (!matchesSignature(bytes, mime)) return json({ success: false, error: "The file contents do not match the selected file type." }, 415);
        await env.PROTECTED_BUCKET.put(key, bytes, {
          httpMetadata: { contentType: mime, cacheControl: "private, no-store" },
          customMetadata: { ownerId: String(auth.user.id), uploadedAt: new Date().toISOString(), source: "DCDS protected upload" }
        });
        const saved = await env.PROTECTED_BUCKET.head(key);
        if (!saved || saved.size !== size) return json({ success: false, error: "Private R2 upload verification failed." }, 502);
        return json({ success: true, key, size: saved.size, contentType: mime }, 201);
      } catch {
        return json({ success: false, error: "Cloudflare could not store the private file. Please retry." }, 502);
      }
    }

    const key = url.searchParams.get("key") || "";
    if (!validKey(key)) return json({ success: false, error: "Invalid private object path." }, 400);

    if (request.method === "DELETE" && url.pathname === "/file") {
      const parts = key.split("/");
      const kind = parts[1] === "r2-receipt" ? "receipt" : parts[1];
      if (kind === "receipt") {
        if (!(await isAdmin(auth))) return json({ success: false, error: "Administrator access is required." }, 403);
      } else if (parts[0] !== auth.user.id && !(await isAdmin(auth))) {
        return json({ success: false, error: "You cannot delete another user's private file." }, 403);
      }
      try {
        await env.PROTECTED_BUCKET.delete(key);
        return json({ success: true, deleted: true });
      } catch {
        return json({ success: false, error: "Cloudflare could not delete the private file." }, 502);
      }
    }

    if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/file") {
      const parts = key.split("/");
      const kind = parts[1] === "r2-receipt" ? "receipt" : parts[1];
      let allowed = false;

      if (kind === "receipt") {
        allowed = await isAdmin(auth);
      } else {
        allowed = await canReadCommunityFile(auth, key);
      }
      if (!allowed) return json({ success: false, error: "You do not have permission to access this private file." }, 403);

      try {
        const object = request.method === "HEAD"
          ? await env.PROTECTED_BUCKET.head(key)
          : await env.PROTECTED_BUCKET.get(key);
        if (!object) return json({ success: false, error: "Private file not found." }, 404);
        const headers = new Headers(CORS);
        object.writeHttpMetadata(headers);
        headers.set("Content-Length", String(object.size));
        headers.set("Cache-Control", "private, no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Disposition", "inline");
        return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
      } catch {
        return json({ success: false, error: "Private file could not be read from Cloudflare." }, 502);
      }
    }

    return json({ success: false, error: "Not found." }, 404);
  }
};
