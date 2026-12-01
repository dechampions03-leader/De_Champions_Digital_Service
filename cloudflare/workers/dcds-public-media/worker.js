const SUPABASE_URL = "https://qxsenflgaweeadvggnyp.supabase.co";
const MAX_SHOWCASE_UPLOAD_BYTES = 50 * 1024 * 1024;
const MIME_EXTENSIONS = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "image/gif": "gif", "image/avif": "avif", "video/mp4": "mp4",
  "video/webm": "webm", "video/quicktime": "mov"
};
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Range, X-Object-Key, X-File-Size",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, ETag",
  "Access-Control-Max-Age": "86400"
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function validKey(key) {
  return typeof key === "string" &&
    /^r2\/[a-z0-9]+(?:-[a-z0-9]+)*\/[1-9][0-9]{0,2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|avif|mp4|webm|mov)$/i.test(key);
}

async function isPublishedShowcasePath(key, apiKey) {
  if (!apiKey) return { ok: false, published: false };
  try {
    const lookup = new URL(SUPABASE_URL + "/rest/v1/dcds_showcase_items");
    lookup.searchParams.set("select", "media_path");
    lookup.searchParams.set("media_path", "eq." + key);
    lookup.searchParams.set("is_published", "eq.true");
    lookup.searchParams.set("limit", "1");
    const response = await fetch(lookup, { headers: { apikey: apiKey } });
    if (!response.ok) return { ok: false, published: false };
    const rows = await response.json();
    return { ok: true, published: Array.isArray(rows) && rows.some(row => row.media_path === key) };
  } catch {
    return { ok: false, published: false };
  }
}

async function verifyAdmin(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!apiKey) return { ok: false, status: 503, error: "Worker variable SUPABASE_PUBLISHABLE_KEY is missing." };
  if (!authorization.startsWith("Bearer ")) return { ok: false, status: 401, error: "Sign in to your DCDS administrator account first." };

  const headers = { apikey: apiKey, Authorization: authorization };
  let userResponse;
  try {
    userResponse = await fetch(SUPABASE_URL + "/auth/v1/user", { headers });
  } catch {
    return { ok: false, status: 503, error: "DCDS account verification is temporarily unavailable." };
  }
  if (!userResponse.ok) return { ok: false, status: 401, error: "Your DCDS session is invalid or has expired. Sign in again." };

  let user;
  try { user = await userResponse.json(); } catch {
    return { ok: false, status: 401, error: "Could not verify your DCDS account." };
  }
  if (!user || !user.id || !(user.email_confirmed_at || user.phone_confirmed_at)) {
    return { ok: false, status: 403, error: "A verified DCDS account is required." };
  }

  let adminResponse;
  try {
    adminResponse = await fetch(SUPABASE_URL + "/rest/v1/rpc/is_dcds_admin", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: "{}"
    });
  } catch {
    return { ok: false, status: 503, error: "DCDS administrator verification is temporarily unavailable." };
  }
  if (!adminResponse.ok) return { ok: false, status: 503, error: "DCDS administrator verification failed. Please try again." };

  let isAdmin = false;
  try { isAdmin = await adminResponse.json(); } catch {
    return { ok: false, status: 503, error: "Could not read the administrator verification result." };
  }
  if (isAdmin !== true) return { ok: false, status: 403, error: "This action is restricted to authorized DCDS administrators." };
  return { ok: true, user };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return json({
        service: "DCDS Public Media Service",
        status: "online",
        bucketBindingConfigured: Boolean(env.MEDIA_BUCKET),
        publishableKeyConfigured: Boolean(env.SUPABASE_PUBLISHABLE_KEY),
        maximumShowcaseUploadBytes: MAX_SHOWCASE_UPLOAD_BYTES
      });
    }

    if (!env.MEDIA_BUCKET) return json({ success: false, error: "R2 binding MEDIA_BUCKET is not configured." }, 503);

    if (url.pathname === "/admin/upload" && request.method === "POST") {
      const auth = await verifyAdmin(request, env);
      if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);

      const key = request.headers.get("X-Object-Key") || "";
      const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
      const size = Number(request.headers.get("X-File-Size") || request.headers.get("Content-Length") || 0);

      if (!validKey(key)) return json({ success: false, error: "Invalid DCDS Showcase object path." }, 400);
      if (!Object.prototype.hasOwnProperty.call(MIME_EXTENSIONS, contentType)) {
        return json({ success: false, error: "This file type is not allowed for the DCDS Showcase." }, 415);
      }
      const extension = key.slice(key.lastIndexOf(".") + 1).toLowerCase();
      if (MIME_EXTENSIONS[contentType] !== extension) {
        return json({ success: false, error: "The file extension does not match its content type." }, 415);
      }
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_SHOWCASE_UPLOAD_BYTES) {
        return json({ success: false, error: "Showcase uploads in this first release must be between 1 byte and 50 MiB." }, 413);
      }
      if (!request.body) return json({ success: false, error: "The upload body is empty." }, 400);

      try {
        // R2 needs a known-length stream. FixedLengthStream enforces the
        // declared size and fails if the client sends too few or too many bytes.
        const fixedLength = new FixedLengthStream(size);
        const uploadPromise = env.MEDIA_BUCKET.put(key, fixedLength.readable, {
          httpMetadata: { contentType, cacheControl: "public, max-age=86400" },
          customMetadata: { uploadedBy: String(auth.user.id), source: "DCDS administrator Showcase", uploadSize: String(size) }
        });
        uploadPromise.catch(() => {});
        await request.body.pipeTo(fixedLength.writable);
        const uploaded = await uploadPromise;
        if (!uploaded) throw new Error("R2 did not confirm the Showcase upload.");

        const saved = await env.MEDIA_BUCKET.head(key);
        if (!saved || saved.size !== size) {
          await env.MEDIA_BUCKET.delete(key);
          return json({ success: false, error: "R2 upload verification did not match the uploaded file size." }, 502);
        }
        return json({
          success: true,
          key,
          size: saved.size,
          contentType,
          publicUrl: url.origin + "/media/" + key.split("/").map(encodeURIComponent).join("/")
        }, 201);
      } catch {
        try { await env.MEDIA_BUCKET.delete(key); } catch {}
        return json({ success: false, error: "Cloudflare R2 could not store this file. Please retry." }, 502);
      }
    }

    if (url.pathname === "/admin/object" && request.method === "DELETE") {
      const auth = await verifyAdmin(request, env);
      if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
      const key = request.headers.get("X-Object-Key") || "";
      if (!validKey(key)) return json({ success: false, error: "Invalid DCDS Showcase object path." }, 400);
      try {
        await env.MEDIA_BUCKET.delete(key);
        return json({ success: true, key, deleted: true });
      } catch {
        return json({ success: false, error: "Cloudflare R2 could not remove this file." }, 502);
      }
    }

    // Authenticated administrator preview for unpublished/draft Showcase media.
    // The response is fetched as a Blob by the admin page; it is never a public URL.
    if (url.pathname === "/admin/media" && (request.method === "GET" || request.method === "HEAD")) {
      const auth = await verifyAdmin(request, env);
      if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
      const key = url.searchParams.get("key") || "";
      if (!validKey(key)) return json({ success: false, error: "Invalid DCDS Showcase object path." }, 400);
      try {
        const object = request.method === "HEAD"
          ? await env.MEDIA_BUCKET.head(key)
          : await env.MEDIA_BUCKET.get(key);
        if (!object) return new Response("Media not found", { status: 404, headers: CORS });
        const headers = new Headers(CORS);
        object.writeHttpMetadata(headers);
        headers.set("Content-Length", String(object.size));
        headers.set("Cache-Control", "private, no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
      } catch {
        return json({ success: false, error: "Draft media could not be read from R2." }, 502);
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { ...CORS, Allow: "GET, HEAD, POST, DELETE, OPTIONS" } });
    }
    if (!url.pathname.startsWith("/media/")) return new Response("Not found", { status: 404, headers: CORS });

    let key;
    try {
      const parts = url.pathname.slice("/media/".length).split("/");
      if (!parts.length || parts.some(part => !part)) return new Response("Invalid media path", { status: 400, headers: CORS });
      key = parts.map(part => decodeURIComponent(part)).join("/");
    } catch {
      return new Response("Invalid media path", { status: 400, headers: CORS });
    }
    if (key.split("/").some(part => part === "." || part === ".." || part.includes("\\"))) {
      return new Response("Invalid media path", { status: 400, headers: CORS });
    }

    // Only publish Showcase objects whose Supabase metadata row is published.
    // If Supabase cannot confirm the published state, fail closed.
    const publishedCheck = await isPublishedShowcasePath(key, env.SUPABASE_PUBLISHABLE_KEY);
    if (!publishedCheck.ok) return new Response("Showcase publication status could not be verified", { status: 503, headers: CORS });
    if (!publishedCheck.published) return new Response("Media not found", { status: 404, headers: CORS });

    try {
      let object;
      const rangeHeader = request.headers.get("Range");

      if (request.method === "HEAD") {
        object = await env.MEDIA_BUCKET.head(key);
      } else if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { ...CORS, "Accept-Ranges": "bytes" } });
        const metadata = await env.MEDIA_BUCKET.head(key);
        if (!metadata) return new Response("Media not found", { status: 404, headers: CORS });

        let start;
        let end;
        if (!match[1]) {
          const suffixLength = Number(match[2]);
          if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
            return new Response(null, { status: 416, headers: { ...CORS, "Content-Range": "bytes */" + metadata.size } });
          }
          start = Math.max(0, metadata.size - suffixLength);
          end = metadata.size - 1;
        } else {
          start = Number(match[1]);
          end = match[2] ? Number(match[2]) : metadata.size - 1;
        }
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= metadata.size) {
          return new Response(null, { status: 416, headers: { ...CORS, "Content-Range": "bytes */" + metadata.size } });
        }

        end = Math.min(end, metadata.size - 1);
        const length = end - start + 1;
        object = await env.MEDIA_BUCKET.get(key, { range: { offset: start, length } });
        if (!object) return new Response("Media not found", { status: 404, headers: CORS });
        const headers = new Headers(CORS);
        object.writeHttpMetadata(headers);
        headers.set("Content-Length", String(length));
        headers.set("Content-Range", "bytes " + start + "-" + end + "/" + metadata.size);
        headers.set("Accept-Ranges", "bytes");
        headers.set("Cache-Control", "public, max-age=86400");
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(object.body, { status: 206, headers });
      } else {
        object = await env.MEDIA_BUCKET.get(key);
      }

      if (!object) return new Response("Media not found", { status: 404, headers: CORS });
      const headers = new Headers(CORS);
      object.writeHttpMetadata(headers);
      headers.set("Content-Type", headers.get("Content-Type") || "application/octet-stream");
      headers.set("Content-Length", String(object.size));
      headers.set("Accept-Ranges", "bytes");
      headers.set("Cache-Control", "public, max-age=86400");
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
    } catch {
      return new Response("Unable to read media from R2", { status: 502, headers: CORS });
    }
  }
};
