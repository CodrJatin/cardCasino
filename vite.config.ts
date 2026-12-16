import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "client",
  plugins: [react()],
  build: { outDir: "../dist/client", emptyOutDir: true },
  server: {
    port: Number(process.env.PORT) || 5173,
    proxy: { "/socket.io": { target: `http://127.0.0.1:${Number(process.env.API_PORT) || 3011}`, ws: true } },
  },
  test: { root: ".", include: ["shared/**/*.test.ts", "server/**/*.test.ts", "client/**/*.test.ts"] },
} as any);
