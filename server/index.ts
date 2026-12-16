/** Server entry point (bundled to dist/server/index.js). */
import { createServer } from "./app";

// `--dev` pins the API to 3011 (the Vite dev server proxies to it, and PORT belongs to Vite there);
// API_PORT moves it when 3011 is taken. In production (Render) PORT is provided.
const DEV_PORT = Number(process.env.API_PORT) || 3011;
const port = process.argv.includes("--dev") ? DEV_PORT : Number(process.env.PORT) || DEV_PORT;
const server = createServer();

server.listen(port).then((p) => {
  console.log(`[server] listening on :${p}`);
});

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`[server] ${signal} received, shutting down`);
  // Don't hang forever on lingering connections.
  setTimeout(() => process.exit(0), 10_000).unref();
  server.close().then(() => process.exit(0));
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
