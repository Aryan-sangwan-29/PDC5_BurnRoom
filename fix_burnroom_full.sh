#!/usr/bin/env bash
set -euo pipefail
mkdir -p public

cat <<'SERVER_EOF' > server.js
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
        res.setHeader("Set-Cookie", `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=43200`);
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

server.listen(PORT, () => {
  console.log(`BurnRoom running on http://localhost:${PORT} (Gate code: ${GATE_CODE})`);
});
SERVER_EOF

cat <<'INDEX_EOF' > public/index.html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Create Room — BurnRoom</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body class="br-body">
  <canvas id="ambientCanvas" class="br-canvas"></canvas>
  <header class="br-nav">
    <a href="/index.html" class="br-brand"><span class="br-dot"></span>BurnRoom</a>
    <nav class="br-links">
      <a href="/index.html" class="br-active">Create</a>
      <a href="/join.html">Join</a>
      <a href="/about.html">Zero-Store Proof</a>
      <button id="logoutBtn" class="br-ghost-btn" type="button">Logout</button>
    </nav>
  </header>

  <main class="br-stage-grid">
    <section class="br-editorial-hero">
      <p class="br-kicker">EPHEMERAL ROOM LAUNCHER</p>
      <h1>Spin up a <em>RAM-only</em> stage in seconds.</h1>
      <p class="br-lead">Choose a temporary nickname, cap participants, and set an auto-burn timer. No database rows are ever created.</p>
      <div class="br-flow-strip">
        <span>01. Generate #key</span>
        <span>02. Share invite</span>
        <span>03. Auto-wipe</span>
      </div>
    </section>

    <form id="createForm" class="br-sheet-form">
      <h2>Create Confidential Room</h2>
      <label class="br-label" for="createNick">Alias / Display Name</label>
      <input id="createNick" class="br-input" type="text" placeholder="e.g. Aryan" maxlength="24" required />

      <label class="br-label">Max Participants</label>
      <div class="br-chip-row" id="maxUsersRow">
        <button type="button" class="br-chip" data-value="2">2</button>
        <button type="button" class="br-chip" data-value="3">3</button>
        <button type="button" class="br-chip" data-value="4">4</button>
        <button type="button" class="br-chip br-chip-on" data-value="5">5</button>
      </div>

      <label class="br-label">Auto-Burn Timer</label>
      <div class="br-chip-row" id="durationRow">
        <button type="button" class="br-chip" data-value="5">5m</button>
        <button type="button" class="br-chip br-chip-on" data-value="15">15m</button>
        <button type="button" class="br-chip" data-value="30">30m</button>
        <button type="button" class="br-chip" data-value="60">60m</button>
      </div>

      <div id="createError" class="br-error"></div>
      <button id="createBtn" class="br-primary-btn" type="submit">Launch BurnRoom -></button>
    </form>
  </main>

  <footer class="br-footer">
    <span>PDC5 BurnRoom · In-memory Map only</span>
    <span>Shortcut: Ctrl+Shift+B to wipe</span>
  </footer>

  <script src="/style-bg.js"></script>
  <script src="/auth-guard.js"></script>
  <script src="/crypto.js"></script>
  <script src="/create.js"></script>
</body>
</html>
INDEX_EOF

cat <<'JOIN_EOF' > public/join.html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Join Room — BurnRoom</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body class="br-body">
  <canvas id="ambientCanvas" class="br-canvas"></canvas>
  <header class="br-nav">
    <a href="/index.html" class="br-brand"><span class="br-dot"></span>BurnRoom</a>
    <nav class="br-links">
      <a href="/index.html">Create</a>
      <a href="/join.html" class="br-active">Join</a>
      <a href="/about.html">Zero-Store Proof</a>
      <button id="logoutBtn" class="br-ghost-btn" type="button">Logout</button>
    </nav>
  </header>

  <main class="br-stage-grid">
    <section class="br-editorial-hero">
      <p class="br-kicker">KEY-FRAGMENT ENTRY</p>
      <h1>Decrypt locally with the <em>#hash</em> key.</h1>
      <p class="br-lead">Paste the full invite link including the fragment key. Optional safety code verifies your peer before connecting.</p>
    </section>

    <form id="joinForm" class="br-sheet-form">
      <h2>Join Existing Room</h2>
      <label class="br-label" for="roomInput">Invite Link or Room ID</label>
      <input id="roomInput" class="br-input" type="text" placeholder="Paste full link with #key" required />
      <label class="br-label" for="joinNick">Your Alias</label>
      <input id="joinNick" class="br-input" type="text" placeholder="e.g. Peer-2" maxlength="24" required />
      <label class="br-label" for="safetyInput">Safety Code (Optional)</label>
      <input id="safetyInput" class="br-input" type="text" placeholder="e.g. 4829-1104" />
      <div id="joinError" class="br-error"></div>
      <button id="joinBtn" class="br-primary-btn" type="submit">Enter Room -></button>
    </form>
  </main>

  <footer class="br-footer">
    <span>PDC5 BurnRoom · Client-side AES-GCM</span>
    <span>Zero server-side chat logs</span>
  </footer>

  <script src="/style-bg.js"></script>
  <script src="/auth-guard.js"></script>
  <script src="/crypto.js"></script>
  <script src="/join.js"></script>
</body>
</html>
JOIN_EOF

cat <<'CREATE_JS_EOF' > public/create.js
(function () {
  const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const API_BASE = isLocal ? "" : window.location.origin;

  const form = document.getElementById("createForm");
  const nickInput = document.getElementById("createNick");
  const errEl = document.getElementById("createError");
  const btn = document.getElementById("createBtn");

  let maxUsers = 5;
  let minutes = 15;

  function wireChips(containerId, setter) {
    const row = document.getElementById(containerId);
    if (!row) return;
    row.querySelectorAll(".br-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        row.querySelectorAll(".br-chip").forEach((c) => c.classList.remove("br-chip-on"));
        chip.classList.add("br-chip-on");
        setter(Number(chip.dataset.value));
      });
    });
  }

  wireChips("maxUsersRow", (v) => { maxUsers = v; });
  wireChips("durationRow", (v) => { minutes = v; });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.textContent = "";
    if (typeof isCryptoReady !== "function" || !isCryptoReady()) {
      errEl.textContent = "Web Crypto requires HTTPS or localhost.";
      return;
    }
    const alias = nickInput.value.trim();
    if (!alias) return;

    btn.disabled = true;
    btn.textContent = "Allocating RAM room...";

    const roomId = generateRoomId();
    const keyText = generateRoomKeyText();

    try {
      const res = await fetch(`${API_BASE}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, maxUsers, minutes })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        errEl.textContent = data.error || "Could not create room.";
        btn.disabled = false;
        btn.textContent = "Launch BurnRoom ->";
        return;
      }
      sessionStorage.setItem("br_alias", alias);
      window.location.href = `/room.html?room=${encodeURIComponent(roomId)}#${keyText}`;
    } catch {
      errEl.textContent = "Server unreachable. Check if Node server is running.";
      btn.disabled = false;
      btn.textContent = "Launch BurnRoom ->";
    }
  });
})();
CREATE_JS_EOF

cat <<'JOIN_JS_EOF' > public/join.js
(function () {
  const form = document.getElementById("joinForm");
  const roomInput = document.getElementById("roomInput");
  const nickInput = document.getElementById("joinNick");
  const safetyInput = document.getElementById("safetyInput");
  const errEl = document.getElementById("joinError");
  const btn = document.getElementById("joinBtn");

  function parseInvite(raw) {
    const t = raw.trim();
    if (t.startsWith("http://") || t.startsWith("https://")) {
      const u = new URL(t);
      return {
        roomId: (u.searchParams.get("room") || u.searchParams.get("id") || "").toLowerCase(),
        keyText: (u.hash || "").replace(/^#/, "")
      };
    }
    if (t.includes("#")) {
      const [id, key] = t.split("#");
      return { roomId: id.trim().toLowerCase(), keyText: key.trim() };
    }
    return { roomId: t.toLowerCase(), keyText: "" };
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.textContent = "";
    const { roomId, keyText } = parseInvite(roomInput.value);
    const alias = nickInput.value.trim();
    const safety = safetyInput.value.replace(/\s+/g, "");

    if (!/^[a-z0-9]{4,16}$/.test(roomId) || !keyText) {
      errEl.textContent = "Paste a valid invite link including #key.";
      return;
    }
    btn.disabled = true;
    try {
      await importRoomKey(keyText);
      if (safety) {
        const expected = await getSafetyCode(keyText);
        if (safety !== expected) throw new Error("Safety code mismatch.");
      }
      sessionStorage.setItem("br_alias", alias);
      window.location.href = `/room.html?room=${encodeURIComponent(roomId)}#${keyText}`;
    } catch (err) {
      errEl.textContent = err.message || "Invalid key.";
      btn.disabled = false;
    }
  });
})();
JOIN_JS_EOF

cat <<'CSS_EOF' > public/style.css
* { box-sizing: border-box; margin: 0; padding: 0; }
.br-body { font-family: "Inter", system-ui, sans-serif; background: #090b10; color: #f3f4f6; min-height: 100vh; overflow-x: hidden; }
.br-canvas { position: fixed; inset: 0; z-index: -1; pointer-events: none; }
.br-veil { position: fixed; inset: 0; z-index: 999; backdrop-filter: blur(22px); background: rgba(9, 11, 16, 0.88); display: grid; place-items: center; color: #fbbf24; font-weight: 700; cursor: pointer; }
.br-nav { display: flex; justify-content: space-between; align-items: center; padding: 18px 6vw; border-bottom: 1px solid rgba(255,255,255,0.08); backdrop-filter: blur(12px); position: sticky; top: 0; z-index: 20; }
.br-brand { font-weight: 700; letter-spacing: 0.04em; color: #fbbf24; text-decoration: none; display: flex; gap: 10px; align-items: center; }
.br-dot { width: 9px; height: 9px; border-radius: 50%; background: #f59e0b; box-shadow: 0 0 14px #f59e0b; }
.br-links { display: flex; gap: 22px; align-items: center; }
.br-links a { color: #cbd5e1; text-decoration: none; font-size: 0.92rem; }
.br-links a.br-active, .br-links a:hover { color: #fbbf24; }
.br-gate-wrap, .br-stage-grid { display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 48px; padding: 72px 6vw; align-items: center; }
.br-editorial-hero h1, .br-page-title { font-size: clamp(2.3rem, 4.4vw, 3.9rem); line-height: 1.06; margin: 12px 0 18px; }
.br-editorial-hero em, .br-page-title em { color: #fbbf24; font-style: italic; }
.br-kicker { color: #fbbf24; font-size: 0.78rem; letter-spacing: 0.18em; text-transform: uppercase; }
.br-lead { color: #cbd5e1; max-width: 56ch; }
.br-flow-strip, .br-metrics { display: flex; gap: 28px; margin-top: 28px; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 18px; color: #fbbf24; font-size: 0.9rem; }
.br-metrics strong { display: block; font-size: 1.35rem; }
.br-gate-panel, .br-sheet-form { padding: 24px 0 24px 32px; border-left: 1px solid rgba(245,158,11,0.35); display: flex; flex-direction: column; gap: 12px; }
.br-label { font-size: 0.82rem; color: #cbd5e1; margin-top: 4px; }
.br-input { width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(15,23,42,0.72); color: #fff; }
.br-chip-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.br-chip { padding: 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.15); background: transparent; color: #e2e8f0; cursor: pointer; }
.br-chip-on { border-color: #fbbf24; background: rgba(245,158,11,0.16); color: #fbbf24; font-weight: 700; }
.br-primary-btn { padding: 12px 18px; border-radius: 10px; border: none; background: linear-gradient(135deg, #f59e0b, #d97706); color: #090b10; font-weight: 700; cursor: pointer; margin-top: 6px; }
.br-ghost-btn { padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.18); background: transparent; color: #e2e8f0; cursor: pointer; }
.br-danger-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(248,113,113,0.45); background: rgba(239,68,68,0.15); color: #fca5a5; cursor: pointer; }
.br-room-layout { display: grid; grid-template-columns: 1.3fr 0.7fr; gap: 28px; padding: 28px 6vw 64px; min-height: 75vh; }
.br-stage-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.br-pill { padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(251,191,36,0.4); color: #fbbf24; font-size: 0.82rem; }
.br-videos { position: relative; border-radius: 18px; overflow: hidden; background: #05070c; aspect-ratio: 16/9; border: 1px solid rgba(255,255,255,0.1); }
.br-video-main { width: 100%; height: 100%; object-fit: cover; }
.br-video-pip { position: absolute; right: 16px; bottom: 16px; width: 28%; border-radius: 12px; border: 1px solid rgba(251,191,36,0.5); }
.br-blur { filter: blur(18px); }
.br-call-bar { display: flex; gap: 12px; margin-top: 14px; flex-wrap: wrap; }
.br-chat-stream { display: flex; flex-direction: column; border-left: 1px solid rgba(255,255,255,0.1); padding-left: 24px; }
.br-messages { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; max-height: 56vh; }
.br-msg { padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,0.04); }
.br-composer { display: flex; gap: 8px; margin-top: 12px; }
.br-prose-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; margin-top: 28px; }
.br-page { padding: 56px 6vw; }
.br-footer { display: flex; justify-content: space-between; padding: 22px 6vw; border-top: 1px solid rgba(255,255,255,0.08); color: #94a3b8; font-size: 0.85rem; }
.br-error { color: #f87171; min-height: 20px; font-size: 0.9rem; }
@media (max-width: 900px) { .br-gate-wrap, .br-stage-grid, .br-room-layout, .br-prose-grid { grid-template-columns: 1fr; border-left: none; } }
CSS_EOF

echo "Full BurnRoom fix applied."
