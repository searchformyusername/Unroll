import type { Run } from "./storage";
import { driveHeaders, MAX_BYTES } from "./remote";
export { MAX_BYTES };

const tooLarge = "This file is too large. The limit is 25 MB per trajectory.";

function driveError(status?: number) {
  if (status === 413) return new Error(tooLarge);
  if (status === 403)
    return new Error(
      "Google Drive couldn’t share this file. Check that “Anyone with the link” can view and download it, or open a local copy.",
    );
  if (status === 429)
    return new Error(
      "Google Drive’s download limit was reached. Try again later or open a local copy.",
    );
  if (status === 504)
    return new Error(
      "The Google Drive download timed out. Try again or open a local copy.",
    );
  return new Error(
    "Couldn’t download from Google Drive. Try again or open a local copy.",
  );
}

export function parseRun(
  text: string,
  name: string,
  bytes: number,
  signal: AbortSignal,
): Promise<Run> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./import.worker.ts", import.meta.url), {
      type: "module",
    });
    let timer: ReturnType<typeof setTimeout>;
    const done = () => {
      worker.terminate();
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      done();
      reject(new DOMException("Import cancelled.", "AbortError"));
    };
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => {
      done();
      reject(new Error("Parsing timed out. Try a smaller trajectory."));
    }, 30000);
    worker.onmessage = ({ data }) => {
      done();
      if (data.error) reject(new Error(data.error));
      else
        resolve({
          id: crypto.randomUUID(),
          name,
          bytes,
          importedAt: Date.now(),
          originalText: text,
          originalName: name,
          ...data.result,
        });
    };
    worker.onerror = () => {
      done();
      reject(
        new Error("The parser could not start. Please reload and try again."),
      );
    };
    worker.postMessage({ text });
  });
}

// Previous builds interpreted a trajectory header's role as a chat speaker.
// Reopen those snapshots from their local original, preserving names and chat IDs.
export async function refreshProjection(
  run: Run,
  signal: AbortSignal,
): Promise<Run> {
  if (
    run.format !== "chat" ||
    !run.originalText ||
    !run.session.events.every((event) => event.kind === "unknown") ||
    !/"event"\s*:\s*"trajectory"/.test(run.originalText)
  )
    return run;
  try {
    const { format, session, diagnostics } = await parseRun(
      run.originalText,
      run.name,
      run.bytes,
      signal,
    );
    if (format === "trajectory")
      return { ...run, format, session, diagnostics };
  } catch {
    // The existing saved run is still readable if the worker cannot refresh it.
  }
  return run;
}

export async function fetchText(
  input: string,
  signal: AbortSignal,
): Promise<{ text: string; bytes: number; name: string }> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a complete http:// or https:// URL.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Use an HTTP or HTTPS URL without embedded credentials.");
  const drive = driveHeaders(url);
  let response: Response;
  try {
    response = await fetch(drive ? "/api/drive" : url, {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      ...(drive && { headers: drive, redirect: "error", cache: "no-store" }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    if (drive) throw driveError();
    throw new Error(
      "Could not fetch this URL. Check the address and make sure the source allows browser access (CORS), or download the file and open it locally.",
    );
  }
  if (drive && (!response.ok || !response.headers.has("X-Drive-Filename")))
    throw driveError(response.status);
  if (!response.ok)
    throw new Error(
      `The source returned HTTP ${response.status}. Check the URL or open a local file.`,
    );
  if (Number(response.headers.get("content-length")) > MAX_BYTES)
    throw new Error(tooLarge);
  if (!response.body) throw new Error("The source returned an empty response.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "",
    bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        throw new Error(tooLarge);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    if (drive && !signal.aborted && bytes <= MAX_BYTES)
      throw new Error(
        "Google Drive download interrupted. Check the 25 MB limit and try again.",
      );
    throw error;
  } finally {
    reader.releaseLock();
  }
  let name = drive ? "Google Drive trajectory" : "Remote trajectory";
  try {
    name = decodeURIComponent(
      (drive
        ? response.headers.get("X-Drive-Filename")
        : url.pathname.split("/").filter(Boolean).pop()) || name,
    );
  } catch {
    /* Keep a safe fallback for malformed URL escapes. */
  }
  return { text, bytes, name };
}
