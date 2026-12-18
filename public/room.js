const PEER_PREFIX = "pdc5-br-";
const userCountText = document.getElementById("userCountText");
const roomTimer = document.getElementById("roomTimer");
const destroyBtn = document.getElementById("destroyBtn");
const roomIdText = document.getElementById("roomIdText");
const copyIdBtn = document.getElementById("copyIdBtn");
const safetyCodeText = document.getElementById("safetyCodeText");
const copyLinkBtn = document.getElementById("copyLinkBtn");
const chatCard = document.getElementById("chatCard");
const sysBanner = document.getElementById("sysBanner");
const messagesBox = document.getElementById("messagesBox");
const chatForm = document.getElementById("chatForm");
const deleteChatBtn = document.getElementById("deleteChatBtn");
const msgInput = document.getElementById("msgInput");
const closedCard = document.getElementById("closedCard");
const closedTitle = document.getElementById("closedTitle");
const closedText = document.getElementById("closedText");
const params = new URLSearchParams(window.location.search);
const roomId = (params.get("id") || "").toLowerCase();
const keyText = window.location.hash ? window.location.hash.slice(1) : "";
const myNickname = sessionStorage.getItem("burnRoomNick") || "";

let hostConfig = null;
const savedHostText = sessionStorage.getItem("burnRoomHost");
if (savedHostText) {
  try {
    const parsed = JSON.parse(savedHostText);
    if (parsed && parsed.roomId === roomId) {
      hostConfig = parsed;
    }
  } catch (err) {
    hostConfig = null;
  }
}
const isHost = hostConfig !== null;

let roomKey = null;
let peer = null;
let hostConn = null;    
let guestConns = [];     
let maxUsers = 5;
let expiresAt = 0;
let timerInterval = null;
let expiryTimer = null;
let connectTimeout = null;
let roomEnded = false;
let roomReady = false;

function formatTimer(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return minutes + ":" + seconds;
}

function formatTimeNow() {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function scrollToBottom() {
  messagesBox.scrollTop = messagesBox.scrollHeight;
}

function addSystemNote(text) {
  const note = document.createElement("div");
  note.className = "sysMsg";
  note.textContent = text;
  messagesBox.appendChild(note);
  scrollToBottom();
}

function addMessageBubble(sender, text, timeText, isMine) {
  const group = document.createElement("div");
  group.className = isMine ? "msgGroup msgMine" : "msgGroup msgOther";

  const senderEl = document.createElement("span");
  senderEl.className = "msgSender";
  senderEl.textContent = sender;

  const bubble = document.createElement("div");
  bubble.className = "msgBubble";
  bubble.textContent = text;

  const timeEl = document.createElement("span");
  timeEl.className = "msgTime";
  timeEl.textContent = timeText;

  group.appendChild(senderEl);
  group.appendChild(bubble);
  group.appendChild(timeEl);
  messagesBox.appendChild(group);
  scrollToBottom();
}

function broadcastToGuests(msg, skipConn) {
  for (let i = 0; i < guestConns.length; i++) {
    const client = guestConns[i];
    if (client !== skipConn && client.open) {
      client.send(msg);
    }
  }
}

function showClosedScreen(title, message) {
  roomEnded = true;
  roomReady = false;

  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  if (connectTimeout) {
    clearTimeout(connectTimeout);
    connectTimeout = null;
  }
  if (hostConn) {
    hostConn.close();
    hostConn = null;
  }
  if (peer && !peer.destroyed) {
    peer.destroy();
    peer = null;
  }

  roomKey = null;
  messagesBox.innerHTML = "";
  sessionStorage.removeItem("burnRoomNick");
  sessionStorage.removeItem("burnRoomHost");

  chatCard.hidden = true;
  closedCard.hidden = false;
  closedTitle.textContent = title;
  closedText.textContent = message;
  destroyBtn.disabled = true;
  roomTimer.textContent = "00:00";
}

function startCountdown() {
  if (timerInterval) {
    clearInterval(timerInterval);
  }

  function updateTimer() {
    const timeLeft = expiresAt - Date.now();
    const formatted = formatTimer(timeLeft);
    roomTimer.textContent = formatted;
    sysBanner.textContent = "This room will clear in " + formatted + " or when the host leaves.";
    if (timeLeft <= 0) {
      clearInterval(timerInterval);
    }
  }

  updateTimer();
  timerInterval = setInterval(updateTimer, 1000);
}

function closeRoomAsHost(reason) {
  if (roomEnded) return;

  broadcastToGuests({ type: "roomClosed", reason: reason }, null);

  const oldConnections = guestConns.slice();
  const oldPeer = peer;
  guestConns = [];
  peer = null;

  if (reason === "expired") {
    showClosedScreen("Room Expired", "The timer ended. This room and all chats have been cleared.");
  } else {
    showClosedScreen("Room Destroyed", "This room was destroyed and all chats were cleared.");
  }

  setTimeout(function () {
    for (let i = 0; i < oldConnections.length; i++) {
      oldConnections[i].close();
    }
    if (oldPeer && !oldPeer.destroyed) {
      oldPeer.destroy();
    }
  }, 150);
}

function startAsHost() {
  maxUsers = Number(hostConfig.maxUsers) || 5;
  const durationMs = (Number(hostConfig.durationMinutes) || 60) * 60 * 1000;

  peer = new Peer(PEER_PREFIX + roomId);

  peer.on("open", function () {
    if (roomEnded) return;

    expiresAt = Date.now() + durationMs;
    roomReady = true;
    sessionStorage.removeItem("burnRoomHost");

    userCountText.textContent = "Users: 1 / " + maxUsers;
    startCountdown();
    addSystemNote("Room ready. Share the invite link to start chatting.");

    expiryTimer = setTimeout(function () {
      closeRoomAsHost("expired");
    }, durationMs);
  });

  peer.on("connection", function (conn) {
    let accepted = false;

    conn.on("open", function () {
      if (roomEnded) {
        conn.send({ type: "roomError", reason: "notFound" });
        setTimeout(function () { conn.close(); }, 150);
        return;
      }

      if (1 + guestConns.length >= maxUsers) {
        conn.send({ type: "roomError", reason: "full" });
        setTimeout(function () { conn.close(); }, 150);
        return;
      }

      accepted = true;
      guestConns.push(conn);

      const totalUsers = 1 + guestConns.length;
      conn.send({
        type: "joined",
        userCount: totalUsers,
        maxUsers: maxUsers,
        expiresAt: expiresAt
      });

      userCountText.textContent = "Users: " + totalUsers + " / " + maxUsers;
      addSystemNote("Someone joined the room.");

      broadcastToGuests({
        type: "userCount",
        userCount: totalUsers,
        maxUsers: maxUsers,
        note: "Someone joined the room."
      }, conn);
    });

    conn.on("data", async function (msg) {
      if (!accepted || roomEnded || !msg) return;

      if (msg.type === "chat") {
        if (typeof msg.iv === "string" && typeof msg.data === "string") {
          broadcastToGuests({
            type: "chat",
            iv: msg.iv,
            data: msg.data
          }, conn);

          try {
            const plain = await decryptMessage(roomKey, msg.iv, msg.data);
            addMessageBubble(plain.sender, plain.text, plain.time, false);
          } catch (err) {
            addSystemNote("Could not decrypt an incoming message.");
          }
        }
        return;
      }

      if (msg.type === "clearChat") {
        messagesBox.innerHTML = "";
        addSystemNote("Chat cleared.");
        broadcastToGuests({ type: "clearChat" }, null);
        return;
      }

      if (msg.type === "destroyRoom") {
        closeRoomAsHost("destroyed");
      }
    });

    conn.on("close", function () {
      if (!accepted || roomEnded) return;

      const updatedList = [];
      for (let i = 0; i < guestConns.length; i++) {
        if (guestConns[i] !== conn) {
          updatedList.push(guestConns[i]);
        }
      }
      guestConns = updatedList;

      const totalUsers = 1 + guestConns.length;
      userCountText.textContent = "Users: " + totalUsers + " / " + maxUsers;
      addSystemNote("Someone left the room.");

      broadcastToGuests({
        type: "userCount",
        userCount: totalUsers,
        maxUsers: maxUsers,
        note: "Someone left the room."
      }, null);
    });
  });

  peer.on("disconnected", function () {
    if (!roomEnded && peer && !peer.destroyed) {
      peer.reconnect();
    }
  });

  peer.on("error", function (err) {
    if (roomEnded) return;
    if (err && err.type === "unavailable-id") {
      showClosedScreen("Room ID In Use", "Please go back and create a new room.");
    } else if (!roomReady) {
      showClosedScreen("Connection Error", "Could not start the room. Check your internet and try again.");
    } else {
      addSystemNote("Connection issue detected. Existing chats stay open.");
    }
  });
}

function startAsGuest() {
  peer = new Peer();

  connectTimeout = setTimeout(function () {
    if (!roomReady && !roomEnded) {
      showClosedScreen(
        "Could Not Connect",
        "Could not reach the host. They may have left, or the network may block peer-to-peer chat."
      );
    }
  }, 15000);

  peer.on("open", function () {
    if (roomEnded) return;

    hostConn = peer.connect(PEER_PREFIX + roomId, {
      reliable: true,
      serialization: "json"
    });

    hostConn.on("data", async function (msg) {
      if (!msg) return;

      if (msg.type === "joined") {
        if (connectTimeout) {
          clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        roomReady = true;
        userCountText.textContent = "Users: " + msg.userCount + " / " + msg.maxUsers;
        expiresAt = msg.expiresAt;
        startCountdown();
        return;
      }

      if (msg.type === "userCount") {
        userCountText.textContent = "Users: " + msg.userCount + " / " + msg.maxUsers;
        if (msg.note) {
          addSystemNote(msg.note);
        }
        return;
      }

      if (msg.type === "chat") {
        try {
          const plain = await decryptMessage(roomKey, msg.iv, msg.data);
          addMessageBubble(plain.sender, plain.text, plain.time, false);
        } catch (err) {
          addSystemNote("Could not decrypt an incoming message.");
        }
        return;
      }

      if (msg.type === "clearChat") {
        messagesBox.innerHTML = "";
        addSystemNote("Chat cleared.");
        return;
      }

      if (msg.type === "roomClosed") {
        if (msg.reason === "expired") {
          showClosedScreen("Room Expired", "The timer ended. This room and all chats have been cleared.");
        } else {
          showClosedScreen("Room Destroyed", "This room was destroyed and all chats were cleared.");
        }
        return;
      }

      if (msg.type === "roomError") {
        if (msg.reason === "full") {
          showClosedScreen("Room Full", "This room has already reached its maximum number of users.");
        } else {
          showClosedScreen("Room Not Found", "This room has expired or was already destroyed.");
        }
      }
    });

    hostConn.on("close", function () {
      if (!roomEnded) {
        showClosedScreen("Room Closed", "The host closed the room or the connection dropped.");
      }
    });

    hostConn.on("error", function () {
      if (!roomEnded && !roomReady) {
        showClosedScreen(
          "Could Not Connect",
          "Could not reach the host. They may have left, or the network may block peer-to-peer chat."
        );
      }
    });
  });

  peer.on("error", function (err) {
    if (roomEnded) return;
    if (err && err.type === "peer-unavailable") {
      showClosedScreen("Room Not Found", "This room has expired, was destroyed, or the host left.");
    } else if (!roomReady) {
      showClosedScreen("Connection Error", "Could not connect to the room. Please try again.");
    }
  });
}

async function copyText(button, text, doneText) {
  const oldText = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = doneText;
    setTimeout(function () {
      button.textContent = oldText;
    }, 1500);
  } catch (err) {
    window.prompt("Copy this:", text);
  }
}

async function startRoom() {
  if (!roomId || !keyText) {
    showClosedScreen("Invalid Room Link", "This link is missing the room ID or secret key.");
    return;
  }

  if (!myNickname) {
    window.location.href = "index.html?tab=join&id=" + roomId + "#" + keyText;
    return;
  }

  if (!isCryptoReady()) {
    showClosedScreen("Browser Restricted", "Open this app on http://localhost or https://.");
    return;
  }

  if (typeof Peer === "undefined") {
    showClosedScreen("Connection Failed", "Could not load PeerJS. Check your internet and refresh.");
    return;
  }

  try {
    roomKey = await importRoomKey(keyText);
    const code = await getSafetyCode(keyText);
    roomIdText.textContent = roomId;
    safetyCodeText.textContent = code;
  } catch (err) {
    showClosedScreen("Invalid Secret Key", "The invite link looks damaged or incomplete.");
    return;
  }

  sysBanner.textContent = "Connecting to room...";

  if (isHost) {
    startAsHost();
  } else {
    startAsGuest();
  }
}

chatForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const text = msgInput.value.trim();
  if (!text || !roomKey || !roomReady || roomEnded) return;

  const payload = {
    sender: myNickname,
    text: text,
    time: formatTimeNow()
  };

  try {
    const encrypted = await encryptMessage(roomKey, payload);
    const packet = {
      type: "chat",
      iv: encrypted.iv,
      data: encrypted.data
    };

    if (isHost) {
      broadcastToGuests(packet, null);
    } else {
      if (!hostConn || !hostConn.open) return;
      hostConn.send(packet);
    }

    addMessageBubble("You", text, payload.time, true);
    msgInput.value = "";
    msgInput.focus();
  } catch (err) {
    addSystemNote("Could not encrypt or send message.");
  }
});

deleteChatBtn.addEventListener("click", function () {
  if (!roomReady || roomEnded) return;

  if (isHost) {
    messagesBox.innerHTML = "";
    addSystemNote("Chat cleared.");
    broadcastToGuests({ type: "clearChat" }, null);
  } else if (hostConn && hostConn.open) {
    hostConn.send({ type: "clearChat" });
  }
});

destroyBtn.addEventListener("click", function () {
  if (roomEnded) return;

  if (isHost) {
    closeRoomAsHost("destroyed");
  } else if (hostConn && hostConn.open) {
    hostConn.send({ type: "destroyRoom" });
  } else {
    showClosedScreen("Room Closed", "Disconnected from the room.");
  }
});

copyIdBtn.addEventListener("click", function () {
  copyText(copyIdBtn, roomId, "Copied");
});

copyLinkBtn.addEventListener("click", function () {
  const inviteLink = window.location.origin + "/room.html?id=" + roomId + "#" + keyText;
  copyText(copyLinkBtn, inviteLink, "Copied!");
});

window.addEventListener("beforeunload", function () {
  if (isHost && !roomEnded && peer) {
    broadcastToGuests({ type: "roomClosed", reason: "destroyed" }, null);
    peer.destroy();
  }
});

startRoom();