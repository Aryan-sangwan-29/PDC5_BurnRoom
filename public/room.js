const isLocalHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
const WS_URL = isLocalHost
  ? (window.location.protocol === "https:" ? "wss://" : "ws://") + window.location.host
  : "wss://pdc5-burnroom.onrender.com";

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

let roomKey = null;
let ws = null;
let expiresAt = 0;
let currentUserCount = 0;
let timerInterval = null;
let wakeTimer = null;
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

function showClosedScreen(title, message) {
  roomEnded = true;
  roomReady = false;

  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (wakeTimer) {
    clearTimeout(wakeTimer);
    wakeTimer = null;
  }
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
  ws = null;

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
    sysBanner.textContent = "This room will clear automatically in " + formatted + ".";
    if (timeLeft <= 0) {
      clearInterval(timerInterval);
    }
  }

  updateTimer();
  timerInterval = setInterval(updateTimer, 1000);
}

function connectSocket() {
  sysBanner.textContent = "Connecting to server...";

  wakeTimer = setTimeout(function () {
    if (!roomReady && !roomEnded) {
      sysBanner.textContent = "Waking up server, please wait...";
    }
  }, 3500);

  ws = new WebSocket(WS_URL);

  ws.onopen = function () {
    if (roomEnded) return;
    ws.send(JSON.stringify({
      type: "join",
      roomId: roomId
    }));
  };

  ws.onmessage = async function (event) {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (err) {
      return;
    }

    if (!msg || roomEnded) return;

    if (msg.type === "joined") {
      if (wakeTimer) {
        clearTimeout(wakeTimer);
        wakeTimer = null;
      }
      roomReady = true;
      currentUserCount = msg.userCount;
      userCountText.textContent = "Users: " + msg.userCount + " / " + msg.maxUsers;
      expiresAt = msg.expiresAt;
      startCountdown();
      addSystemNote("Connected. Share the invite link to start chatting.");
      return;
    }

    if (msg.type === "userCount") {
      currentUserCount = msg.userCount;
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
  };

  ws.onerror = function () {
    if (!roomEnded && !roomReady) {
      addSystemNote("Connection error. Retrying or check your internet.");
    }
  };

  ws.onclose = function () {
    if (!roomEnded) {
      showClosedScreen("Room Closed", "Disconnected from the room.");
    }
  };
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

  try {
    roomKey = await importRoomKey(keyText);
    const code = await getSafetyCode(keyText);
    roomIdText.textContent = roomId;
    safetyCodeText.textContent = code;
  } catch (err) {
    showClosedScreen("Invalid Secret Key", "The invite link looks damaged or incomplete.");
    return;
  }

  connectSocket();
}

chatForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const text = msgInput.value.trim();
  if (!text || roomEnded) return;

  if (!roomKey || !roomReady || !ws || ws.readyState !== WebSocket.OPEN) {
    addSystemNote("Not connected yet. Please wait.");
    return;
  }

  const payload = {
    sender: myNickname,
    text: text,
    time: formatTimeNow()
  };

  try {
    const encrypted = await encryptMessage(roomKey, payload);
    ws.send(JSON.stringify({
      type: "chat",
      iv: encrypted.iv,
      data: encrypted.data
    }));

    addMessageBubble("You", text, payload.time, true);
    if (currentUserCount < 2) {
      addSystemNote("No one else is in the room yet.");
    }
    msgInput.value = "";
    msgInput.focus();
  } catch (err) {
    addSystemNote("Could not encrypt or send message.");
  }
});

deleteChatBtn.addEventListener("click", function () {
  if (roomEnded) return;

  if (!roomReady || !ws || ws.readyState !== WebSocket.OPEN) {
    addSystemNote("Not connected yet. Cannot clear chat.");
    return;
  }

  ws.send(JSON.stringify({ type: "clearChat" }));
});

destroyBtn.addEventListener("click", function () {
  if (roomEnded) return;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "destroyRoom" }));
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
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
});

startRoom();