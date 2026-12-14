import type { Server as HttpServer } from "http";
import { Server } from "socket.io";
import { env } from "./config/env";
import { ACCESS_COOKIE, verifyAccessToken } from "./modules/auth/tokens";
import { setIO } from "./lib/realtime";

function cookieValue(header: string | undefined, name: string) {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/**
 * Realtime gateway. Authenticated with the same httpOnly access cookie as the REST API.
 * Anonymous sockets may still watch public rooms (discussion, contest standings).
 * Rooms: user:<id> (own submission/run updates), problem:<id> (chat), contest:<id> (standings).
 */
export function createSocketServer(http: HttpServer) {
  const io = new Server(http, {
    cors: { origin: env.FRONTEND_URL, credentials: true },
    path: "/socket.io",
  });

  io.use((socket, next) => {
    const token = cookieValue(socket.handshake.headers.cookie, ACCESS_COOKIE);
    if (token) {
      try {
        const p = verifyAccessToken(token);
        socket.data.user = { id: p.sub, role: p.role };
      } catch {
        /* expired: connect anonymously; client reconnects after refreshing */
      }
    }
    next();
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as { id: string; role: string } | undefined;
    if (user) socket.join(`user:${user.id}`);

    const isRoom = (r: unknown): r is string => typeof r === "string" && /^(problem|contest):[A-Za-z0-9_-]{1,64}$/.test(r);
    socket.on("room:join", (room: unknown) => { if (isRoom(room)) socket.join(room); });
    socket.on("room:leave", (room: unknown) => { if (isRoom(room)) socket.leave(room); });

    // Lightweight "typing…" indicator for the problem chat (not persisted).
    socket.on("discussion:typing", (room: unknown) => {
      if (user && isRoom(room) && room.startsWith("problem:") && socket.rooms.has(room)) {
        socket.to(room).emit("discussion:typing", { userId: user.id });
      }
    });
  });

  setIO(io);
  return io;
}
