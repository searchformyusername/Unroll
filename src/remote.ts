export const MAX_BYTES = 25 * 1024 * 1024;

export function isDriveToken(value: string | null): value is string {
  return value !== null && /^[A-Za-z0-9_-]{1,256}$/.test(value);
}

// Keep file identifiers out of the request URL and discard unrelated share parameters.
export function driveHeaders(url: URL): Record<string, string> | null {
  if (
    url.host !== "drive.google.com" &&
    url.host !== "drive.usercontent.google.com"
  )
    return null;

  const path = url.pathname.replace(/^\/u\/\d+\//, "/");
  const id = /^\/(open|uc|download)\/?$/.test(path)
    ? url.searchParams.get("id")
    : (/^\/file\/(?:u\/\d+\/)?d\/([^/]+)(?:\/(?:view|edit|preview))?\/?$/.exec(
        path,
      )?.[1] ?? null);
  const key = url.searchParams.get("resourcekey");
  if (!isDriveToken(id) || (key !== null && !isDriveToken(key)))
    throw new Error(
      "Paste a Google Drive link to a single file. Folder links aren’t supported.",
    );

  const headers: Record<string, string> = { "X-Drive-File-Id": id };
  if (key) headers["X-Drive-Resource-Key"] = key;
  return headers;
}
