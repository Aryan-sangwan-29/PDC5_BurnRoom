const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const GATE_CODE = (process.env.BURNROOM_GATE_CODE || "BURN-2026").trim();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const COOKIE_NAME = "br_ephemeral_session";

const allowedOrigins = [
  "https://pdc-5-burn-room.vercel.app",
  "https://pdc5-burnroom.onrender.com",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
];

const staticFiles = {
  "/": { file: "login.html", type: "text/html; charset=utf-8" },
  "/login.html": { file: "login.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/join.html": { file: "join.html", type: "text/html; charset=utf-8" },
  "/room.html": { file: "room.html", type: "text/html; charset=utf-8" },
  "/about.html": { file: "about.html", type: "text/html; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/style-bg.js": { file: "style-bg.js", type: "application/javascript; charset=utf-8" },
  "/auth-guard.js": { file: "auth-guard.js", type: "application/javascript; charset=utf-8" },
  "/crypto.js": { file: "crypto.js", type: "application/javascript; charset=utf-8" },
  "/create.js": { file: "create.js", type: "application/javascript; charset=utf-8" },
  "/join.js": { file: "join.js", type: "application/javascript; charset=utf-8" },
  "/room.js": { file: "room.js", type: "application/javascript; charset=utf-8" }
};

const rooms = new Map();

function signToken(alias) {
  const payload = Buffer.from(JSON.stringify({ alias, exp: Date.now() + 1000 * 60 * 60 * 12 })).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return payload + "." + sig;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function getCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name + "=")) return decodeURIComponent(trimmed.slice(name.length + 1));
  }
  return null;
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function broadcast(room, data, skipSocket) {
  const message = JSON.stringify(data);
  for (const client of room.users) {
    if (client !== skipSocket && client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

function destroyRoom(roomId, reason) {
  const room = rooms.get(roomId);
  if (!room) return;
  clearTimeout(room.timer);
  rooms.delete(roomId);
  const payload = JSON.stringify({ type: "roomClosed", reason });
  for (const client of room.users) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
      client.close();
    }
  }
}

function parseJsonBody(req, limitBytes, cb) {
  let body = "";
  let tooLarge = false;
  req.on("data", (chunk) => {
    if (tooLarge) return;
    body += chunk;
    if (body.length > limitBytes) {
      tooLarge = true;
      sendJson(resFallback, 413, { error: "Payload too large." });
      req.destroy();
    }
  });
  req.on("end", () => {
    if (tooLarge) return;
    try {
      cb(null, JSON.parse(body || "{}"));
    } catch {
      cb(new Error("Invalid JSON"));
    }
  });
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const cleanPath = (req.url || "/").split("?")[0];
  if (cleanPath === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && cleanPath === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && cleanPath === "/api/rtc-config") {
    const turnUrl = process.env.TURN_URL || "";
    const turnUser = process.env.TURN_USERNAME || "";
    const turnPass = process.env.TURN_CREDENTIAL || "";
    const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
    if (turnUrl) {
      iceServers.push(turnUser ? { urls: turnUrl, username: turnUser, credential: turnPass } : { urls: turnUrl });
    }
    return sendJson(res, 200, { iceServers });
  }

  if (req.method === "POST" && cleanPath === "/api/auth/login") {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(raw || "{}");
        const code = String(parsed.code || "").trim();
        const alias = String(parsed.alias || "Ghost").trim().slice(0, 18) || "Ghost";
        if (code !== GATE_CODE) {
          return sendJson(res, 401, { ok: false, message: "Invalid ephemeral gate code." });
        }
        const token = signToken(alias);
        const isHttps = req.headers["x-forwarded-proto"] === "https";
        const cookieFlags = `HttpOnly; Path=/; SameSite=Lax; Max-Age=43200${isHttps ? "; Secure" : ""}`;
        res.setHeader("Set-Cookie", `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieFlags}`);
        sendJson(res, 200, { ok: true, alias });
      } catch {
        sendJson(res, 400, { ok: false, message: "Bad request." });
      }
    });
    return;
  }

  if (req.method === "POST" && cleanPath === "/api/auth/logout") {
    res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && cleanPath === "/api/auth/me") {
    const session = verifyToken(getCookie(req, COOKIE_NAME));
    return sendJson(res, 200, { authenticated: Boolean(session), alias: session ? session.alias : null });
  }

  if (req.method === "POST" && (cleanPath === "/api/rooms" || cleanPath === "/api/create")) {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      try {
        const data = JSON.parse(raw || "{}");
        const roomId = String(data.roomId || "").toLowerCase().trim();
        const maxUsers = Number(data.maxUsers || 5);
        const minutes = Number(data.minutes || data.durationMinutes || 15);
        if (!/^[a-z0-9]{4,16}$/.test(roomId)) return sendJson(res, 400, { error: "Invalid room id." });
        if (!Number.isInteger(maxUsers) || maxUsers < 2 || maxUsers > 5) return sendJson(res, 400, { error: "Max users must be 2-5." });
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) return sendJson(res, 400, { error: "Invalid timer." });
        if (rooms.has(roomId)) return sendJson(res, 409, { error: "Room already exists. Try again." });

        const durationMs = minutes * 60 * 1000;
        const expiresAt = Date.now() + durationMs;
        const timer = setTimeout(() => destroyRoom(roomId, "expired"), durationMs);
        rooms.set(roomId, { id: roomId, maxUsers, expiresAt, users: [], timer });
        sendJson(res, 201, { ok: true, roomId, maxUsers, expiresAt });
      } catch {
        sendJson(res, 400, { error: "Bad request." });
      }
    });
    return;
  }

  const fileInfo = staticFiles[cleanPath];
  if (!fileInfo) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const filePath = path.join(__dirname, "public", fileInfo.file);
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Server error");
      return;
    }
    res.writeHead(200, { "Content-Type": fileInfo.type });
    res.end(content);
  });
});

const wss = new WebSocket.Server({ server, maxPayload: 524288 });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url || "", "http://localhost");
  const roomId = (url.searchParams.get("room") || url.searchParams.get("id") || "").toLowerCase().trim();
  const room = rooms.get(roomId);
  if (!room || Date.now() >= room.expiresAt) {
    ws.close(1008, "Room unavailable");
    return;
  }
  if (room.users.length >= room.maxUsers) {
    ws.close(1008, "Room full");
    return;
  }

  room.users.push(ws);
  ws.send(JSON.stringify({ type: "joined", userCount: room.users.length, maxUsers: room.maxUsers, expiresAt: room.expiresAt }));
  broadcast(room, { type: "peerJoined", count: room.users.length, maxUsers: room.maxUsers }, ws);

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "chat" || msg.type === "voice" || msg.type === "webrtc") {
      broadcast(room, msg, ws);
    } else if (msg.type === "clearChat") {
      broadcast(room, { type: "clearChat" }, null);
    } else if (msg.type === "burn" || msg.type === "destroyRoom") {
      destroyRoom(roomId, "burned");
    }
  });

  ws.on("close", () => {
    room.users = room.users.filter((u) => u !== ws);
    if (room.users.length === 0) {
      destroyRoom(roomId, "empty");
    } else {
      broadcast(room, { type: "peerLeft", count: room.users.length, maxUsers: room.maxUsers }, null);
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`BurnRoom running on http://localhost:${PORT} (Gate code: ${GATE_CODE})`);
  });
}

module.exports = server;
