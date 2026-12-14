import type { Server } from "socket.io";

/** Holder so services can emit without importing the HTTP server (avoids import cycles). */
let io: Server | null = null;
export const setIO = (server: Server) => { io = server; };
export const emitToUser = (userId: string, event: string, data: unknown) => io?.to(`user:${userId}`).emit(event, data);
export const emitToRoom = (room: string, event: string, data: unknown) => io?.to(room).emit(event, data);
