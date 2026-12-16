import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import { getWordOfTheDay } from "./wordOfTheDay";
import { openApiSpec } from "./openapi";

const app = express();
const httpServer = createServer(app);

app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;
const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";

const io = new Server(httpServer, {
  cors: {
    origin: CLIENT_URL,
    methods: ["GET", "POST"],
  },
});

// --- Middlewares de sécurité ---

const securityHeaders = helmet();
// Swagger UI charge un script et un style inline : on assouplit la CSP uniquement sur /docs.
const docsSecurityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
});

app.use((req, res, next) =>
  req.path.startsWith("/docs")
    ? docsSecurityHeaders(req, res, next)
    : securityHeaders(req, res, next)
);

app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 100,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Trop de requêtes, réessaie dans une minute." },
    })
);

app.use(express.json());

app.use((_req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", CLIENT_URL);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST");
  next();
});

// --- Routes HTTP ---

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/word-of-the-day", async (_req, res) => {
  try {
    res.json({ word: await getWordOfTheDay() });
  } catch (err) {
    console.error("[word-of-the-day]", err);
    res.status(503).json({ error: "Mot du jour indisponible, réessaie plus tard." });
  }
});

// --- Documentation OpenAPI / Swagger UI ---

app.get("/openapi.json", (_req, res) => {
  res.json(openApiSpec);
});

app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

// --- Logique Socket.IO (documentée dans openapi.ts, extension x-socket-io) ---

const rooms = new Map<string, Map<string, number>>();

function addUser(room: string, pseudo: string): number {
  if (!rooms.has(room)) rooms.set(room, new Map());
  const members = rooms.get(room)!;
  members.set(pseudo, (members.get(pseudo) ?? 0) + 1);
  return members.size;
}

function removeUser(room: string, pseudo: string): number {
  const members = rooms.get(room);
  if (!members) return 0;
  const count = (members.get(pseudo) ?? 0) - 1;
  if (count > 0) members.set(pseudo, count);
  else members.delete(pseudo);
  if (members.size === 0) rooms.delete(room);
  return members.size;
}

function usersCount(room: string): number {
  return rooms.get(room)?.size ?? 0;
}

function isValidString(value: unknown, maxLength: number): value is string {
  return (
      typeof value === "string" &&
      value.trim().length > 0 &&
      value.trim().length <= maxLength
  );
}

function createSocketLimiter(max: number, windowMs: number) {
  let timestamps: number[] = [];
  return (): boolean => {
    const now = Date.now();
    timestamps = timestamps.filter((t) => now - t < windowMs);
    if (timestamps.length >= max) return false;
    timestamps.push(now);
    return true;
  };
}

function readPayload(payload: unknown): Record<string, unknown> {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
}

io.on("connection", (socket) => {
  console.log(`[socket] connecté : ${socket.id}`);

  let currentRoom: string | null = null;
  let currentPseudo: string | null = null;

  const allowJoin = createSocketLimiter(10, 60 * 1000);
  const allowMessage = createSocketLimiter(20, 10 * 1000);

  socket.on("join-room", (payload: unknown) => {
    if (!allowJoin()) {
      socket.emit("error", { message: "Trop de tentatives, réessaie dans une minute." });
      return;
    }

    const { pseudo, room } = readPayload(payload);

    if (!isValidString(pseudo, 20)) {
      socket.emit("error", { message: "Pseudo invalide (1-20 caractères)." });
      return;
    }
    if (!isValidString(room, 30)) {
      socket.emit("error", { message: "Nom de room invalide (1-30 caractères)." });
      return;
    }

    const cleanPseudo = pseudo.trim();
    const cleanRoom = room.trim();

    if (currentRoom && currentPseudo) {
      const previousRoom = currentRoom;
      const previousPseudo = currentPseudo;
      socket.leave(previousRoom);
      const count = removeUser(previousRoom, previousPseudo);
      io.to(previousRoom).emit("user-left", { pseudo: previousPseudo, usersCount: count });
    }

    socket.join(cleanRoom);
    currentRoom = cleanRoom;
    currentPseudo = cleanPseudo;
    const count = addUser(cleanRoom, cleanPseudo);

    socket.emit("joined", { room: cleanRoom, pseudo: cleanPseudo, usersCount: count });

    socket.to(cleanRoom).emit("user-joined", { pseudo: cleanPseudo, usersCount: count });

    console.log(`[socket] ${cleanPseudo} a rejoint la room "${cleanRoom}"`);
  });

  socket.on("send-message", (payload: unknown) => {
    if (!currentRoom || !currentPseudo) {
      socket.emit("error", { message: "Rejoins une room avant d'envoyer un message." });
      return;
    }

    if (!allowMessage()) {
      socket.emit("error", { message: "Tu envoies trop de messages, ralentis un peu." });
      return;
    }

    const { content } = readPayload(payload);

    if (!isValidString(content, 500)) {
      socket.emit("error", { message: "Message invalide (1-500 caractères)." });
      return;
    }

    const message = {
      pseudo: currentPseudo,
      content: content.trim(),
      timestamp: new Date().toISOString(),
    };

    io.to(currentRoom).emit("new-message", message);
  });

  socket.on("disconnect", () => {
    if (currentRoom && currentPseudo) {
      const count = removeUser(currentRoom, currentPseudo);
      io.to(currentRoom).emit("user-left", { pseudo: currentPseudo, usersCount: count });
      console.log(`[socket] ${currentPseudo} a quitté "${currentRoom}" (${usersCount(currentRoom)} restants)`);
    }

    console.log(`[socket] déconnecté : ${socket.id}`);
  });
});

// --- Démarrage ---

httpServer.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});
