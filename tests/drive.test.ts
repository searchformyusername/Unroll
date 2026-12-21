import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../api/drive";
import { fetchText, MAX_BYTES } from "../src/importer";
import { driveHeaders } from "../src/remote";

const id = "sample_Id-12";
const link = `https://drive.google.com/file/d/${id}/view?usp=sharing`;
const signal = new AbortController().signal;
const request = () =>
  new Request("https://app.example/api/drive", {
    headers: { "X-Drive-File-Id": id },
  });
const attachment = {
  "Content-Disposition": 'attachment; filename="run.jsonl"',
};

afterEach(() => vi.unstubAllGlobals());

describe("Google Drive imports", () => {
  it.each([
    link,
    `https://drive.google.com/file/u/0/d/${id}/preview`,
    `https://drive.google.com/open?id=${id}`,
    `https://drive.google.com/uc?export=download&id=${id}`,
    `https://drive.usercontent.google.com/download?id=${id}`,
  ])("recognizes %s", (url) => {
    expect(driveHeaders(new URL(url))).toEqual({ "X-Drive-File-Id": id });
  });

  it("leaves other hosts on the direct URL path", () => {
    expect(
      driveHeaders(new URL(link.replace(".com", ".com.example"))),
    ).toBeNull();
  });

  it("rejects folders, credentials, and malformed file links before fetching", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const url of [
      "https://drive.google.com/drive/folders/sample",
      "https://drive.google.com/open?id=bad%2Fid",
      "https://user@drive.google.com/open?id=sample",
      link + "&resourcekey=bad%0Akey",
    ])
      await expect(fetchText(url, signal)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("streams the download with the original name and sends only the file ID and resource key", async () => {
    const text = '{"role":"user","content":"café"}\n';
    const fetch = vi
      .fn()
      .mockImplementationOnce((path: string, options: RequestInit) =>
        GET(new Request(new URL(path, "https://app.example"), options)),
      )
      .mockResolvedValueOnce(
        new Response(text, {
          headers: {
            "Content-Disposition":
              "attachment; filename=run.jsonl; filename*=UTF-8''caf%C3%A9.jsonl",
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const result = await fetchText(
      link + "&resourcekey=0-Ab_C&extra=discard",
      signal,
    );
    expect(result).toEqual({
      text,
      bytes: new TextEncoder().encode(text).byteLength,
      name: "café.jsonl",
    });
    expect(fetch).toHaveBeenNthCalledWith(1, "/api/drive", {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      headers: { "X-Drive-File-Id": id, "X-Drive-Resource-Key": "0-Ab_C" },
    });
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      new URL(
        `https://drive.usercontent.google.com/download?id=${id}&export=download&resourcekey=0-Ab_C`,
      ),
      {
        credentials: "omit",
        redirect: "manual",
        signal: expect.any(AbortSignal),
      },
    );
  });

  it.each([
    [403, "Anyone with the link"],
    [413, "25 MB"],
    [429, "limit"],
    [504, "timed out"],
    [502, "Google Drive"],
  ] as const)("reports a useful error for %s", async (status, message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status })),
    );
    await expect(fetchText(link, signal)).rejects.toThrow(message);
  });

  it("rejects a static site's HTML fallback before parsing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html/>")));
    await expect(fetchText(link, signal)).rejects.toThrow("Google Drive");
  });
});

describe("Drive download route", () => {
  it("never fetches arbitrary URLs or forwards malformed identifiers", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const value of [
      "",
      "https://example.com",
      "id&other=1",
      "x".repeat(257),
    ]) {
      const req = request();
      req.headers.set("X-Drive-File-Id", value);
      expect((await GET(req)).status).toBe(400);
    }
    const req = request();
    req.headers.set("X-Drive-Resource-Key", "key&extra=x");
    expect((await GET(req)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("disables caching and serves file bytes as data with no Google cookies", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("{}", {
          headers: {
            ...attachment,
            "Set-Cookie": "session=x",
            "Content-Type": "text/plain",
          },
        }),
      ),
    );
    const result = await GET(request());
    expect(result.headers.get("X-Drive-Filename")).toBe("run.jsonl");
    expect(result.headers.get("Cache-Control")).toContain("no-store");
    expect(result.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(result.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(result.headers.has("Set-Cookie")).toBe(false);
    expect(await result.text()).toBe("{}");
  });

  it.each([
    [200, 403],
    [302, 403],
    [404, 403],
    [429, 429],
    [503, 502],
  ])(
    "does not relay a Drive error or confirmation page (HTTP %s)",
    async (status, expected) => {
      const fetch = vi.fn().mockResolvedValue(
        new Response("<html/>", {
          status,
          headers: {
            "Content-Type": "text/html",
            Location: "https://example.com",
          },
        }),
      );
      vi.stubGlobal("fetch", fetch);
      const response = await GET(request());
      expect(response.status).toBe(expected);
      expect(response.body).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("cancels oversized downloads and rejects overflows without a declared size", async () => {
    const cancel = vi.fn();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new ReadableStream({ cancel }), {
          headers: { ...attachment, "Content-Length": String(MAX_BYTES + 1) },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array(MAX_BYTES + 1), {
          headers: attachment,
        }),
      );
    vi.stubGlobal("fetch", fetch);
    expect((await GET(request())).status).toBe(413);
    expect(cancel).toHaveBeenCalled();
    await expect((await GET(request())).arrayBuffer()).rejects.toThrow("25 MB");
  });
});
