/**
 * HTTP + Socket.IO server factory. Importing this file has no side effects;
 * server/index.ts is the entry point that calls start(). Tests call
 * createServer() and listen on an ephemeral port.
 */
import { existsSync } from "node:fs";
import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Server } from "socket.io";
import type { Ack, ClientToServer, ServerToClient } from "../shared/protocol";
import { RoomManager, userMessage, type RoomTiming } from "./rooms";
import { createVoiceServiceFromEnv, type VoiceService } from "./voice";

export interface ServerOptions {
  roomTiming?: Partial<RoomTiming>;
  /** Directory with the built client; defaults to ../client next to the bundle. */
  clientDir?: string;
  /** Optional voice service override (defaults to env-configured LiveKit or disabled). */
  voice?: VoiceService;
}

export interface AppServer {
  httpServer: HttpServer;
  io: Server<ClientToServer, ServerToClient>;
  rooms: RoomManager;
  /** Resolves with the bound port (pass 0 for an ephemeral port). */
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

/** dist/server/index.js -> dist/client. When run from source via tsx, use dist/client too. */
function defaultClientDir(): string {
  const file = fileURLToPath(import.meta.url);
  const here = dirname(file);
  return file.endsWith(".ts") ? join(here, "..", "dist", "client") : join(here, "..", "client");
}

export function createServer(opts: ServerOptions = {}): AppServer {
  const app = express();
  app.disable("x-powered-by");

  app.get("/healthz", (_req, res) => {
    res.type("text/plain").send("ok");
  });

  const clientDir = process.env.CLIENT_DIR || opts.clientDir || defaultClientDir();
  const indexHtml = join(clientDir, "index.html");
  if (existsSync(clientDir)) app.use(express.static(clientDir, { index: false, maxAge: "1h" }));
  // SPA fallback so invite links like /t/ABC234 load the app.
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/socket.io")) return next();
    if (!existsSync(indexHtml)) {
      res.status(404).type("text/plain").send("Client not built. Run `npm run build` (or use the Vite dev server).");
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexHtml);
  });

  const httpServer = createHttpServer(app);
  const io = new Server<ClientToServer, ServerToClient>(httpServer, {
    cors: { origin: ["http://localhost:5173", "http://127.0.0.1:5173"] },
    maxHttpBufferSize: 16 * 1024,
  });

  const voice = opts.voice ?? createVoiceServiceFromEnv();
  const rooms = new RoomManager(
    {
      emit: (socketId, event, ...args) => {
        (io.to(socketId).emit as (ev: string, ...a: unknown[]) => boolean)(event, ...args);
      },
      disconnect: (socketId) => {
        io.sockets.sockets.get(socketId)?.disconnect(true);
      },
    },
    opts.roomTiming,
    voice,
  );

  /** Run a handler and always answer the ack (if the client sent one). */
  function respond<T extends object>(ack: unknown, fn: () => T | void): void {
    const reply = (typeof ack === "function" ? ack : () => {}) as Ack<any>;
    try {
      const out = fn();
      reply({ ok: true, ...(out ?? {}) });
    } catch (err) {
      const msg = userMessage(err);
      if (msg === null) console.error("[socket] handler error", err);
      reply({ ok: false, error: msg ?? "Something went wrong. Please try again." });
    }
  }

  /** Async counterpart to respond() for handlers returning promises. */
  function respondAsync<T extends object>(ack: unknown, fn: () => Promise<T | void>): void {
    const reply = (typeof ack === "function" ? ack : () => {}) as Ack<any>;
    fn().then(
      (out) => reply({ ok: true, ...(out ?? {}) }),
      (err) => {
        const msg = userMessage(err);
        if (msg === null) console.error("[socket] handler error", err);
        reply({ ok: false, error: msg ?? "Something went wrong. Please try again." });
      },
    );
  }

  /** For events without an ack: swallow and log unexpected errors. */
  function quietly(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      if (userMessage(err) === null) console.error("[socket] handler error", err);
    }
  }

  io.on("connection", (socket) => {
    // Listeners are typed by the contract, but payloads are untrusted: managers re-validate everything.
    socket.on("room:create", (p, ack) => respond(ack, () => rooms.create(socket.id, p)));
    socket.on("room:join", (p, ack) => respond(ack, () => rooms.join(socket.id, p)));
    socket.on("room:cancelJoin", () => quietly(() => rooms.cancelJoin(socket.id)));
    socket.on("room:peek", (p, ack) => respond(ack, () => rooms.peek(p)));
    socket.on("room:leave", () => quietly(() => rooms.leave(socket.id)));
    socket.on("room:lock", (p, ack) => respond(ack, () => rooms.lock(socket.id, p)));
    socket.on("room:admit", (p, ack) => respond(ack, () => rooms.admit(socket.id, p)));
    socket.on("room:deny", (p, ack) => respond(ack, () => rooms.deny(socket.id, p)));
    socket.on("room:kick", (p, ack) => respond(ack, () => rooms.kick(socket.id, p)));
    socket.on("room:rename", (p, ack) => respond(ack, () => rooms.rename(socket.id, p)));
    socket.on("table:create", (p, ack) => respond(ack, () => rooms.createTable(socket.id, p)));
    socket.on("table:sit", (p, ack) => respond(ack, () => rooms.sit(socket.id, p)));
    socket.on("table:stand", (ack) => respond(ack, () => rooms.stand(socket.id)));
    socket.on("table:view", (p, ack) => respond(ack, () => rooms.look(socket.id, p)));
    socket.on("table:call", (p, ack) => respond(ack, () => rooms.call(socket.id, p)));
    socket.on("table:close", (p, ack) => respond(ack, () => rooms.closeTable(socket.id, p)));
    socket.on("table:settings", (p, ack) => respond(ack, () => rooms.settings(socket.id, p)));
    socket.on("table:start", (p, ack) => respond(ack, () => rooms.start(socket.id, p)));
    socket.on("table:end", (p, ack) => respond(ack, () => rooms.end(socket.id, p)));
    socket.on("table:addBot", (p, ack) => respond(ack, () => rooms.addBot(socket.id, p)));
    socket.on("table:remove", (p, ack) => respond(ack, () => rooms.unseat(socket.id, p)));
    socket.on("table:switchGame", (p, ack) => respond(ack, () => rooms.switchGame(socket.id, p)));
    socket.on("chat:send", (p, ack) => respond(ack, () => rooms.chat(socket.id, p)));
    socket.on("game:action", (a, ack) => respond(ack, () => rooms.gameAction(socket.id, a)));
    socket.on("game:command", (c, ack) => respond(ack, () => rooms.gameCommand(socket.id, c)));
    socket.on("voice:token", (p, ack) => {
      // Handle clients that omit the optional payload and pass ack as the first argument.
      if (typeof p === "function") return respondAsync(p, () => rooms.voiceToken(socket.id));
      return respondAsync(ack, () => rooms.voiceToken(socket.id, p));
    });
    socket.on("voice:mute", (p, ack) => respondAsync(ack, () => rooms.voiceMute(socket.id, p)));
    socket.on("net:ping", (ack) => {
      if (typeof ack === "function") ack();
    });
    socket.on("disconnect", () => quietly(() => rooms.disconnect(socket.id)));
  });

  return {
    httpServer,
    io,
    rooms,
    listen: (port) =>
      new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(port, () => {
          const addr = httpServer.address();
          resolve(typeof addr === "object" && addr ? addr.port : port);
        });
      }),
    close: () =>
      new Promise((resolve) => {
        rooms.disposeAll();
        io.close(() => resolve());
      }),
  };
}
