/*
 * DCDS public Showcase media delivery route.
 *
 * Insert this block inside the Worker fetch(request, env) function,
 * after the /migrate-batch handler and BEFORE the final Not found response.
 *
 * It only serves keys already present in the Worker FILES allowlist.
 * Keep the R2 bucket itself private.
 */
if (
  (request.method === "GET" || request.method === "HEAD") &&
  url.pathname.startsWith("/media/")
) {
  let key;

  try {
    key = url.pathname
      .slice("/media/".length)
      .split("/")
      .map(segment => decodeURIComponent(segment))
      .join("/");
  } catch {
    return new Response("Invalid media path", { status: 400 });
  }

  const approvedFile = FILES.find(file => file.key === key);

  if (!approvedFile) {
    return new Response("Not found", { status: 404 });
  }

  if (!env.MEDIA_BUCKET) {
    return new Response("Media storage is not configured", { status: 503 });
  }

  let byteRange = null;
  let partialResponse = false;

  if (request.method === "GET") {
    const rangeHeader = request.headers.get("Range");

    if (rangeHeader) {
      const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);

      if (!match || (!match[1] && !match[2])) {
        return new Response(null, {
          status: 416,
          headers: {
            "Content-Range": "bytes */" + approvedFile.size,
            "Accept-Ranges": "bytes"
          }
        });
      }

      let start;
      let end;

      if (!match[1]) {
        const suffixLength = Number(match[2]);

        if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
          return new Response(null, {
            status: 416,
            headers: {
              "Content-Range": "bytes */" + approvedFile.size,
              "Accept-Ranges": "bytes"
            }
          });
        }

        start = Math.max(0, approvedFile.size - suffixLength);
        end = approvedFile.size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : approvedFile.size - 1;
      }

      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end < start ||
        start >= approvedFile.size
      ) {
        return new Response(null, {
          status: 416,
          headers: {
            "Content-Range": "bytes */" + approvedFile.size,
            "Accept-Ranges": "bytes"
          }
        });
      }

      end = Math.min(end, approvedFile.size - 1);
      byteRange = {
        offset: start,
        length: end - start + 1
      };
      partialResponse = true;
    }
  }

  let object;

  try {
    object = request.method === "HEAD"
      ? await env.MEDIA_BUCKET.head(key)
      : await env.MEDIA_BUCKET.get(
          key,
          byteRange ? { range: byteRange } : undefined
        );
  } catch {
    return new Response("Media read failed", { status: 502 });
  }

  if (!object) {
    return new Response("Media not found in R2", { status: 404 });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);

  headers.set("Content-Type", approvedFile.type);
  headers.set("Cache-Control", "public, max-age=86400");
  headers.set("CDN-Cache-Control", "public, max-age=86400");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Length",
    String(byteRange ? byteRange.length : object.size)
  );

  if (partialResponse && byteRange) {
    const end = byteRange.offset + byteRange.length - 1;
    headers.set(
      "Content-Range",
      "bytes " + byteRange.offset + "-" + end + "/" + approvedFile.size
    );
  }

  return new Response(
    request.method === "HEAD" ? null : object.body,
    {
      status: partialResponse ? 206 : 200,
      headers
    }
  );
}
