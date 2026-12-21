import { isDriveToken, MAX_BYTES } from "../src/remote.js";

const noStore = { "Cache-Control": "private, no-store" };

function failure(status: number) {
  return new Response(null, { status, headers: noStore });
}

function filename(disposition: string) {
  const encoded = /;\s*filename\*=UTF-8'[^']*'([^;]+)/i.exec(disposition);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // Fall back to the plain filename when the encoded value is malformed.
    }
  }
  const plain = /;\s*filename=(?:"([^"]+)"|([^;]+))/i.exec(disposition);
  return plain?.[1] || plain?.[2] || "Google Drive trajectory";
}

export async function GET(request: Request): Promise<Response> {
  const id = request.headers.get("X-Drive-File-Id");
  const key = request.headers.get("X-Drive-Resource-Key");
  if (!isDriveToken(id) || (key !== null && !isDriveToken(key)))
    return failure(400);

  // Only anonymous downloads from this fixed host. Never follow a sign-in redirect
  // or forward browser headers, cookies or credentials to Google.
  const url = new URL("https://drive.usercontent.google.com/download");
  url.searchParams.set("id", id);
  url.searchParams.set("export", "download");
  if (key) url.searchParams.set("resourcekey", key);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30000)]);
  let file: Response;
  try {
    file = await fetch(url, {
      signal,
      redirect: "manual",
      credentials: "omit",
    });
  } catch {
    return failure(signal.aborted ? 504 : 502);
  }

  const disposition = file.headers.get("content-disposition") || "";
  if (
    file.status !== 200 ||
    !file.body ||
    !/^attachment\b/i.test(disposition) ||
    /^text\/html/i.test(file.headers.get("content-type") || "")
  ) {
    await file.body?.cancel();
    if (file.status === 429) return failure(429);
    return failure(file.status >= 500 ? 502 : 403);
  }
  if (Number(file.headers.get("content-length")) > MAX_BYTES) {
    await file.body.cancel();
    return failure(413);
  }

  // Enforce the limit even on responses with no size or a compressed body.
  let bytes = 0;
  const body = file.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BYTES) throw new Error("Drive file exceeds 25 MB.");
        controller.enqueue(chunk);
      },
    }),
  );
  const name = filename(disposition).replace(/[\\/\x00-\x1f\x7f]/g, "_");
  return new Response(body, {
    headers: {
      ...noStore,
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
      "X-Content-Type-Options": "nosniff",
      "X-Drive-Filename": encodeURIComponent(name),
    },
  });
}
