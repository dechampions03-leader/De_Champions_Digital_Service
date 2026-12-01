const SUPABASE_URL = "https://qxsenflgaweeadvggnyp.supabase.co";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Range, X-Object-Key, X-File-Size",
  "Access-Control-Expose-Headers": "Content-Length, Content-Type, Content-Range, Accept-Ranges",
  "Access-Control-Max-Age": "86400"
};

const MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "application/zip": "zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx"
};
const MAX_ASSIGNMENT_BYTES = 50 * 1024 * 1024;
const MAX_COURSE_RESOURCE_BYTES = 50 * 1024 * 1024;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, private" }
  });
}

function validKey(key) {
  if (typeof key !== "string") return false;
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const community = new RegExp("^" + uuid + "/r2-(avatar|project|credential)/" + uuid + "\\.(jpg|png|webp|pdf)$", "i");
  const receipt = new RegExp("^" + uuid + "/r2-receipt/" + uuid + "\\.(jpg|png|webp|pdf)$", "i");
  const assignment = new RegExp("^" + uuid + "/r2-assignment/" + uuid + "/" + uuid + "\\.(jpg|png|webp|pdf|mp4|webm|zip)$", "i");
  const course = new RegExp("^r2-course/" + uuid + "/" + uuid + "\\.(jpg|png|webp|pdf|mp4|webm|zip|docx|xlsx|pptx)$", "i");
  return community.test(key) || receipt.test(key) || assignment.test(key) || course.test(key);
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


async function canReadPrivateFile(auth, key) {
  const parts = key.split("/");
  if (parts[0] === "r2-course") {
    return (await isAdmin(auth)) ||
      rowVisible(auth, "course_materials", "google_drive_url", key);
  }
  if (parts[1] === "r2-assignment") {
    if (parts[0] !== auth.user.id && !(await isAdmin(auth))) return false;
    return rowVisible(auth, "assignment_submissions", "submission_url", key);
  }
  return canReadCommunityFile(auth, key);
}

async function assignmentUploadAllowed(auth, assignmentId) {
  try {
    const assignmentUrl = new URL(SUPABASE_URL + "/rest/v1/assignments");
    assignmentUrl.searchParams.set("select", "id,course_id,due_at,allow_late_submissions");
    assignmentUrl.searchParams.set("id", "eq." + assignmentId);
    assignmentUrl.searchParams.set("status", "eq.published");
    assignmentUrl.searchParams.set("limit", "1");
    const assignmentResponse = await fetch(assignmentUrl, {
      headers: { apikey: auth.apiKey, Authorization: auth.authorization }
    });
    if (!assignmentResponse.ok) return false;
    const assignments = await assignmentResponse.json();
    const assignment = Array.isArray(assignments) ? assignments[0] : null;
    if (!assignment) return false;

    if (assignment.due_at && new Date(assignment.due_at).getTime() < Date.now() && assignment.allow_late_submissions !== true) {
      return false;
    }

    const enrollmentUrl = new URL(SUPABASE_URL + "/rest/v1/enrollments");
    enrollmentUrl.searchParams.set("select", "id");
    enrollmentUrl.searchParams.set("user_id", "eq." + auth.user.id);
    enrollmentUrl.searchParams.set("course_id", "eq." + assignment.course_id);
    enrollmentUrl.searchParams.set("limit", "1");
    const enrollmentResponse = await fetch(enrollmentUrl, {
      headers: { apikey: auth.apiKey, Authorization: auth.authorization }
    });
    if (!enrollmentResponse.ok) return false;
    const enrollments = await enrollmentResponse.json();
    return Array.isArray(enrollments) && enrollments.length > 0;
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
  if (mime === "video/mp4") return bytes.length >= 8 && String.fromCharCode(...bytes.slice(4,8)) === "ftyp";
  if (mime === "video/webm") return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (mime === "application/zip" || mime.startsWith("application/vnd.openxmlformats-officedocument.")) {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  }
  return false;
}

async function readPrefixAndRebuild(body, mime) {
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < 16) {
      const item = await reader.read();
      if (item.done) break;
      chunks.push(item.value);
      total += item.value.byteLength;
    }
    const prefix = new Uint8Array(Math.min(total, 16));
    let offset = 0;
    for (const chunk of chunks) {
      const take = Math.min(chunk.byteLength, prefix.length - offset);
      if (take > 0) prefix.set(chunk.subarray(0, take), offset);
      offset += take;
      if (offset >= prefix.length) break;
    }
    if (!matchesSignature(prefix, mime)) {
      await reader.cancel();
      return { ok: false };
    }
    const rebuilt = new ReadableStream({
      async pull(controller) {
        if (chunks.length) {
          controller.enqueue(chunks.shift());
          return;
        }
        const item = await reader.read();
        if (item.done) {
          controller.close();
          try { reader.releaseLock(); } catch {}
        } else {
          controller.enqueue(item.value);
        }
      },
      async cancel(reason) {
        await reader.cancel(reason);
      }
    });
    return { ok: true, body: rebuilt };
  } catch {
    try { await reader.cancel(); } catch {}
    return { ok: false };
  }
}

function enforceUploadSize(body, expectedSize, maximumSize, onInvalidSize) {
  const reader = body.getReader();
  let received = 0;

  return new ReadableStream({
    async pull(controller) {
      try {
        const item = await reader.read();

        if (item.done) {
          if (received !== expectedSize) {
            onInvalidSize();
            controller.error(new Error("The uploaded byte count does not match the declared file size."));
          } else {
            controller.close();
          }
          try { reader.releaseLock(); } catch {}
          return;
        }

        received += item.value.byteLength;
        if (received > expectedSize || received > maximumSize) {
          onInvalidSize();
          try { await reader.cancel(); } catch {}
          controller.error(new Error("The upload exceeds its declared or permitted size."));
          return;
        }

        controller.enqueue(item.value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    }
  });
}

function uploadPolicy(key, mime, size) {
  const parts = key.split("/");
  const kind = parts[1] === "r2-receipt" ? "receipt" : parts[0] === "r2-course" ? "course" : parts[1];
  const limits = {
    "r2-avatar": 3 * 1024 * 1024,
    "r2-project": 5 * 1024 * 1024,
    "r2-credential": 8 * 1024 * 1024,
    receipt: 8 * 1024 * 1024,
    "r2-assignment": MAX_ASSIGNMENT_BYTES,
    course: MAX_COURSE_RESOURCE_BYTES
  };
  const allowed = {
    "r2-avatar": ["image/jpeg", "image/png", "image/webp"],
    "r2-project": ["image/jpeg", "image/png", "image/webp"],
    "r2-credential": ["application/pdf", "image/jpeg", "image/png"],
    receipt: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
    "r2-assignment": ["application/pdf", "image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "application/zip"],
    course: ["application/pdf", "image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "application/zip", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.openxmlformats-officedocument.presentationml.presentation"]
  };
  if (!limits[kind] || !allowed[kind] || !allowed[kind].includes(mime)) return { ok: false, error: "This file type is not allowed for this DCDS private upload." };
  if (!Number.isSafeInteger(size) || size <= 0 || size > limits[kind]) return { ok: false, error: "The file exceeds the allowed size for this private upload." };
  if (MIME_EXTENSIONS[mime] !== key.slice(key.lastIndexOf(".") + 1).toLowerCase()) return { ok: false, error: "The file extension does not match its content type." };
  return { ok: true, kind, maxBytes: limits[kind] };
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
      } else if (policy.kind === "course") {
        if (!(await isAdmin(auth))) return json({ success: false, error: "Only authorized DCDS administrators can upload course resources." }, 403);
      } else if (policy.kind === "r2-assignment") {
        if (parts[0] !== auth.user.id) return json({ success: false, error: "You can only upload files to your own private folder." }, 403);
        if (!(await assignmentUploadAllowed(auth, parts[2]))) return json({ success: false, error: "You must be enrolled in this published assignment and within its submission window." }, 403);
      } else {
        if (parts[0] !== auth.user.id) return json({ success: false, error: "You can only upload files to your own private folder." }, 403);
        if (!(await activeCommunityAccess(auth))) return json({ success: false, error: "Active DCDS Community access is required for this upload." }, 403);
      }

      if (!request.body) return json({ success: false, error: "The upload body is empty." }, 400);
      let invalidBodySize = false;
      try {
        const inspected = await readPrefixAndRebuild(request.body, mime);
        if (!inspected.ok) return json({ success: false, error: "The file contents do not match the selected file type." }, 415);
        const sizeCheckedBody = enforceUploadSize(
          inspected.body,
          size,
          policy.maxBytes,
          () => { invalidBodySize = true; }
        );

        // R2 requires a known-length stream. FixedLengthStream preserves the
        // declared length while the upstream stream verifies the actual bytes.
        const fixedLength = new FixedLengthStream(size);
        const uploadPromise = env.PROTECTED_BUCKET.put(key, fixedLength.readable, {
          httpMetadata: { contentType: mime, cacheControl: "private, no-store" },
          customMetadata: {
            ownerId: String(auth.user.id),
            uploadedAt: new Date().toISOString(),
            source: "DCDS protected upload",
            fileSize: String(size)
          }
        });
        uploadPromise.catch(() => {});
        await sizeCheckedBody.pipeTo(fixedLength.writable);
        const uploaded = await uploadPromise;
        if (!uploaded) throw new Error("R2 did not confirm the private object upload.");

        const saved = await env.PROTECTED_BUCKET.head(key);
        if (!saved || saved.size !== size) {
          await env.PROTECTED_BUCKET.delete(key);
          return json({ success: false, error: "Private R2 upload verification failed." }, 502);
        }
        return json({ success: true, key, size: saved.size, contentType: mime }, 201);
      } catch {
        try { await env.PROTECTED_BUCKET.delete(key); } catch {}
        return json({
          success: false,
          error: invalidBodySize
            ? "The actual uploaded file size does not match the declared size or exceeds the permitted limit."
            : "Cloudflare could not store the private file. Please retry."
        }, invalidBodySize ? 413 : 502);
      }
    }

    const key = url.searchParams.get("key") || "";
    if (!validKey(key)) return json({ success: false, error: "Invalid private object path." }, 400);

    if (request.method === "DELETE" && url.pathname === "/file") {
      const parts = key.split("/");
      const kind = parts[1] === "r2-receipt" ? "receipt" :
        parts[0] === "r2-course" ? "course" : parts[1];
      if (kind === "receipt" || kind === "course") {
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
      const kind = parts[1] === "r2-receipt" ? "receipt" :
        parts[0] === "r2-course" ? "course" : parts[1];
      let allowed = false;

      if (kind === "receipt") {
        allowed = await isAdmin(auth);
      } else if (kind === "course") {
        allowed = await isAdmin(auth) || await rowVisible(auth, "course_materials", "google_drive_url", key);
      } else if (kind === "r2-assignment") {
        allowed = await canReadPrivateFile(auth, key);
      } else {
        allowed = await canReadCommunityFile(auth, key);
      }
      if (!allowed) return json({ success: false, error: "You do not have permission to access this private file." }, 403);

      try {
        const metadata = await env.PROTECTED_BUCKET.head(key);
        if (!metadata) return json({ success: false, error: "Private file not found." }, 404);

        const headers = new Headers(CORS);
        metadata.writeHttpMetadata(headers);
        headers.set("Cache-Control", "private, no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Disposition", "inline");
        headers.set("Accept-Ranges", "bytes");

        if (request.method === "HEAD") {
          headers.set("Content-Length", String(metadata.size));
          return new Response(null, { status: 200, headers });
        }

        const rangeHeader = request.headers.get("Range");
        if (rangeHeader) {
          const match = /^bytes=(\\d*)-(\\d*)$/.exec(rangeHeader.trim());
          if (!match || (!match[1] && !match[2])) {
            headers.set("Content-Range", "bytes */" + metadata.size);
            return new Response(null, { status: 416, headers });
          }

          let start;
          let end;
          if (!match[1]) {
            const suffixLength = Number(match[2]);
            if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
              headers.set("Content-Range", "bytes */" + metadata.size);
              return new Response(null, { status: 416, headers });
            }
            start = Math.max(0, metadata.size - suffixLength);
            end = metadata.size - 1;
          } else {
            start = Number(match[1]);
            end = match[2] ? Number(match[2]) : metadata.size - 1;
          }

          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
              start < 0 || end < start || start >= metadata.size) {
            headers.set("Content-Range", "bytes */" + metadata.size);
            return new Response(null, { status: 416, headers });
          }

          end = Math.min(end, metadata.size - 1);
          const length = end - start + 1;
          const ranged = await env.PROTECTED_BUCKET.get(key, {
            range: { offset: start, length }
          });
          if (!ranged) return json({ success: false, error: "Private file not found." }, 404);
          ranged.writeHttpMetadata(headers);
          headers.set("Content-Length", String(length));
          headers.set("Content-Range", "bytes " + start + "-" + end + "/" + metadata.size);
          headers.set("Cache-Control", "private, no-store");
          headers.set("X-Content-Type-Options", "nosniff");
          headers.set("Content-Disposition", "inline");
          return new Response(ranged.body, { status: 206, headers });
        }

        const object = await env.PROTECTED_BUCKET.get(key);
        if (!object) return json({ success: false, error: "Private file not found." }, 404);
        object.writeHttpMetadata(headers);
        headers.set("Content-Length", String(object.size));
        return new Response(object.body, { status: 200, headers });
      } catch {
        return json({ success: false, error: "Private file could not be read from Cloudflare." }, 502);
      }
    }

    return json({ success: false, error: "Not found." }, 404);
  }
};
