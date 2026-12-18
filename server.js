// Simple in-memory WebSocket server for Burn Room (no database)

const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;

// Allowed frontend URLs for CORS
const allowedOrigins = [
  "https://pdc-5-burn-room.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
];

const staticFiles = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/join.html": { file: "join.html", type: "text/html; charset=utf-8" },
  "/room.html": { file: "room.html", type: "text/html; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/crypto.js": { file: "crypto.js", type: "application/javascript; charset=utf-8" },
  "/create.js": { file: "create.js", type: "application/javascript; charset=utf-8" },
  "/join.js": { file: "join.js", type: "application/javascript; charset=utf-8" },
  "/room.js": { file: "room.js", type: "application/javascript; charset=utf-8" }
};

// Active rooms live only in RAM
const rooms = new Map();

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function broadcast(room, data, skipSocket) {
  const message = JSON.stringify(data);
  for (let i = 0; i < room.users.length; i++) {
    const client = room.users[i];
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

  const payload = JSON.stringify({ type: "roomClosed", reason: reason });
  for (let i = 0; i < room.users.length; i++) {
    const client = room.users[i];
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
      client.close();
    }
  }
}

const server = http.createServer(function (req, res) {
  // Allow cross-origin requests from the Vercel frontend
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

  // Simple health check route (useful to wake up Render before demo)
  if (req.method === "GET" && cleanPath === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  // Create room API
  if (req.method === "POST" && cleanPath === "/api/create") {
    let body = "";

    req.on("data", function (chunk) {
      body = body + chunk;
      if (body.length > 2048) {
        req.destroy();
      }
    });

    req.on("end", function () {
      try {
        const data = JSON.parse(body);
        const roomId = String(data.roomId || "").toLowerCase();
        const maxUsers = Number(data.maxUsers);
        const durationMinutes = Number(data.durationMinutes);

        if (!/^[a-z0-9]{4,16}$/.test(roomId)) {
          return sendJson(res, 400, { error: "Invalid room ID." });
        }
        if (!Number.isInteger(maxUsers) || maxUsers < 2 || maxUsers > 5) {
          return sendJson(res, 400, { error: "Max users must be between 2 and 5." });
        }
        if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 60) {
          return sendJson(res, 400, { error: "Duration must be between 1 and 60 minutes." });
        }
        if (rooms.has(roomId)) {
          return sendJson(res, 409, { error: "Room ID already exists. Please try again." });
        }

        const durationMs = durationMinutes * 60 * 1000;
        const expiresAt = Date.now() + durationMs;

        const timer = setTimeout(function () {
          destroyRoom(roomId, "expired");
        }, durationMs);

        rooms.set(roomId, {
          maxUsers: maxUsers,
          expiresAt: expiresAt,
          users: [],
          timer: timer
        });

        sendJson(res, 200, {
          ok: true,
          roomId: roomId,
          expiresAt: expiresAt
        });
      } catch (err) {
        sendJson(res, 400, { error: "Invalid JSON body." });
      }
    });
    return;
  }

  // Serve static files from public/ folder (keeps local dev working too)
  const fileInfo = staticFiles[cleanPath];
  if (req.method === "GET" && fileInfo) {
    const filePath = path.join(__dirname, "public", fileInfo.file);
    fs.readFile(filePath, function (err, content) {
      if (err) {
        console.log("Missing file:", fileInfo.file);
        res.writeHead(500);
        res.end("Could not load file: " + fileInfo.file);
        return;
      }
      res.writeHead(200, { "Content-Type": fileInfo.type });
      res.end(content);
    });
    return;
  }

  console.log("404:", req.method, cleanPath);
  res.writeHead(404);
  res.end("Not found");
});

const wss = new WebSocket.Server({ server: server, maxPayload: 16384 });

// Keep idle WebSocket connections alive on cloud proxies
const pingTimer = setInterval(function () {
  wss.clients.forEach(function (client) {
    if (client.readyState === WebSocket.OPEN) {
      client.ping();
    }
  });
}, 30000);

wss.on("close", function () {
  clearInterval(pingTimer);
});

wss.on("connection", function (ws) {
  ws.roomId = null;

  ws.on("message", function (rawMessage) {
    let msg;
    try {
      msg = JSON.parse(rawMessage.toString());
    } catch (err) {
      return;
    }

    if (msg.type === "join") {
      if (ws.roomId) return;

      const roomId = String(msg.roomId || "").toLowerCase();
      const room = rooms.get(roomId);

      if (!room || Date.now() >= room.expiresAt) {
        ws.send(JSON.stringify({ type: "roomError", reason: "notFound" }));
        ws.close();
        return;
      }

      if (room.users.length >= room.maxUsers) {
        ws.send(JSON.stringify({ type: "roomError", reason: "full" }));
        ws.close();
        return;
      }

      ws.roomId = roomId;
      room.users.push(ws);

      ws.send(JSON.stringify({
        type: "joined",
        userCount: room.users.length,
        maxUsers: room.maxUsers,
        expiresAt: room.expiresAt
      }));

      broadcast(room, {
        type: "userCount",
        userCount: room.users.length,
        maxUsers: room.maxUsers,
        note: "Someone joined the room."
      }, ws);
      return;
    }

    if (!ws.roomId || !rooms.has(ws.roomId)) return;
    const room = rooms.get(ws.roomId);

    if (msg.type === "chat") {
      if (typeof msg.iv === "string" && typeof msg.data === "string") {
        broadcast(room, {
          type: "chat",
          iv: msg.iv,
          data: msg.data
        }, ws);
      }
      return;
    }

    if (msg.type === "clearChat") {
      broadcast(room, { type: "clearChat" }, null);
      return;
    }

    if (msg.type === "destroyRoom") {
      destroyRoom(ws.roomId, "destroyed");
    }
  });

  ws.on("close", function () {
    const roomId = ws.roomId;
    if (!roomId || !rooms.has(roomId)) return;

    const room = rooms.get(roomId);
    room.users = room.users.filter(function (client) {
      return client !== ws;
    });

    if (room.users.length === 0) {
      destroyRoom(roomId, "empty");
    } else {
      broadcast(room, {
        type: "userCount",
        userCount: room.users.length,
        maxUsers: room.maxUsers,
        note: "Someone left the room."
      }, null);
    }
  });
});

server.listen(PORT, function () {
  console.log("Burn Room server running at http://localhost:" + PORT);
});