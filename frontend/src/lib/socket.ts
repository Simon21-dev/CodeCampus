import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

/** One shared Socket.IO connection, authenticated by the same httpOnly cookie as the API. */
export function getSocket(): Socket {
  if (!socket) socket = io({ path: "/socket.io", withCredentials: true, transports: ["websocket", "polling"] });
  return socket;
}

/** Reconnect so the handshake picks up a new access cookie (after login/refresh). */
export function reconnectSocket() {
  if (socket) { socket.disconnect(); socket.connect(); }
}
