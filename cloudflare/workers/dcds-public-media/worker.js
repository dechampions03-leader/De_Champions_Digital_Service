export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, ETag",
      "Access-Control-Max-Age": "86400"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return new Response(JSON.stringify({
        service: "DCDS Public Media Service",
        status: "online",
        bucketBindingConfigured: Boolean(env.MEDIA_BUCKET)
      }, null, 2), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { ...corsHeaders, "Allow": "GET, HEAD, OPTIONS" }
      });
    }

    if (!url.pathname.startsWith("/media/")) {
      return new Response("Not found", { status: 404, headers: corsHeaders });
    }

    if (!env.MEDIA_BUCKET) {
      return new Response("R2 binding MEDIA_BUCKET is not configured", {
        status: 503,
        headers: corsHeaders
      });
    }

    let key;

    try {
      const parts = url.pathname.slice("/media/".length).split("/");
      if (!parts.length || parts.some(part => !part)) {
        return new Response("Invalid media path", { status: 400, headers: corsHeaders });
      }
      key = parts.map(part => decodeURIComponent(part)).join("/");
    } catch {
      return new Response("Invalid media path", { status: 400, headers: corsHeaders });
    }

    if (key.split("/").some(part => part === "." || part === ".." || part.includes("\\"))) {
      return new Response("Invalid media path", { status: 400, headers: corsHeaders });
    }

    try {
      let object;
      let status = 200;
      const rangeHeader = request.headers.get("Range");

      if (request.method === "HEAD") {
        object = await env.MEDIA_BUCKET.head(key);
      } else if (rangeHeader) {
        const match = /^bytes=(\\d*)-(\\d*)$/.exec(rangeHeader.trim());

        if (!match || (!match[1] && !match[2])) {
          return new Response(null, {
            status: 416,
            headers: {
              ...corsHeaders,
              "Accept-Ranges": "bytes"
            }
          });
        }

        const metadata = await env.MEDIA_BUCKET.head(key);
        if (!metadata) {
          return new Response("Media not found", { status: 404, headers: corsHeaders });
        }

        let start;
        let end;

        if (!match[1]) {
          const suffixLength = Number(match[2]);
          if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
            return new Response(null, {
              status: 416,
              headers: { ...corsHeaders, "Content-Range": "bytes */" + metadata.size }
            });
          }
          start = Math.max(0, metadata.size - suffixLength);
          end = metadata.size - 1;
        } else {
          start = Number(match[1]);
          end = match[2] ? Number(match[2]) : metadata.size - 1;
        }

        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 0 ||
          end < start ||
          start >= metadata.size
        ) {
          return new Response(null, {
            status: 416,
            headers: { ...corsHeaders, "Content-Range": "bytes */" + metadata.size }
          });
        }

        end = Math.min(end, metadata.size - 1);
        const length = end - start + 1;
        object = await env.MEDIA_BUCKET.get(key, {
          range: { offset: start, length }
        });

        if (!object) {
          return new Response("Media not found", { status: 404, headers: corsHeaders });
        }

        status = 206;
        const headers = new Headers(corsHeaders);
        object.writeHttpMetadata(headers);
        headers.set("Content-Length", String(length));
        headers.set("Content-Range", "bytes " + start + "-" + end + "/" + metadata.size);
        headers.set("Accept-Ranges", "bytes");
        headers.set("Cache-Control", "public, max-age=86400");
        headers.set("X-Content-Type-Options", "nosniff");

        return new Response(object.body, { status, headers });
      } else {
        object = await env.MEDIA_BUCKET.get(key);
      }

      if (!object) {
        return new Response("Media not found", { status: 404, headers: corsHeaders });
      }

      const headers = new Headers(corsHeaders);
      object.writeHttpMetadata(headers);
      headers.set("Content-Type", headers.get("Content-Type") || "application/octet-stream");
      headers.set("Content-Length", String(object.size));
      headers.set("Accept-Ranges", "bytes");
      headers.set("Cache-Control", "public, max-age=86400");
      headers.set("X-Content-Type-Options", "nosniff");

      return new Response(request.method === "HEAD" ? null : object.body, {
        status,
        headers
      });
    } catch {
      return new Response("Unable to read media from R2", {
        status: 502,
        headers: corsHeaders
      });
    }
  }
};
