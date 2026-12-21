import { Writable } from "node:stream";
import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
import { GET } from "./api/drive";

// Run the same handler locally as Vercel does in production.
function serveDrive(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/drive", async (req, res, next) => {
    if (req.method !== "GET") {
      res.writeHead(405).end();
      return;
    }
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    try {
      const response = await GET(
        new Request("http://localhost/api/drive", {
          headers: req.headers as HeadersInit,
          signal: controller.signal,
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await response.body.pipeTo(Writable.toWeb(res));
      else res.end();
    } catch (error) {
      if (!controller.signal.aborted) next(error);
    }
  });
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: "google-drive",
      configureServer: serveDrive,
      configurePreviewServer: serveDrive,
    },
    {
      name: "production-security-policy",
      apply: "build",
      transformIndexHtml() {
        return [
          {
            tag: "meta",
            attrs: {
              "http-equiv": "Content-Security-Policy",
              content:
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http: https:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'",
            },
            injectTo: "head-prepend",
          },
        ];
      },
    },
  ],
  base: "./",
});
