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
let socket = null;
let expiresAt = 0;
let timerInterval = null;
let roomEnded = false;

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
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  roomKey = null;
  messagesBox.innerHTML = "";
  sessionStorage.removeItem("burnRoomNick");

  chatCard.hidden = true;
  closedCard.hidden = false;
  closedTitle.textContent = title;
  closedText.textContent = message;
  destroyBtn.disabled = true;
  roomTimer.textContent = "00:00";
}

function startCountdown() {
  if (timerInterval) clearInterval(timerInterval);

  function update() {
    const left = expiresAt - Date.now();
    const formatted = formatTimer(left);
    roomTimer.textContent = formatted;
    sysBanner.textContent = "This room will self-destruct in " + formatted + " or when everyone leaves.";
    if (left <= 0) {
      clearInterval(timerInterval);
    }
  }

  update();
  timerInterval = setInterval(update, 1000);
}

async function copyTextSafe(button, text, doneLabel) {
  const oldLabel = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = doneLabel;
    setTimeout(function () {
      button.textContent = oldLabel;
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
    showClosedScreen("Invalid Secret Key", "The invite link appears damaged or incomplete.");
    return;
  }

  const wsProtocol = window.location.protocol === "https:" ? "wss://" : "ws://";
  socket = new WebSocket(wsProtocol + window.location.host);

  socket.onopen = function () {
    socket.send(JSON.stringify({ type: "join", roomId: roomId }));
  };

  socket.onmessage = async function (event) {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (err) {
      return;
    }

    if (msg.type === "joined") {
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
        showClosedScreen("Room Expired", "The countdown ended. This room and all chats have been removed.");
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

  socket.onclose = function () {
    if (!roomEnded) {
      showClosedScreen("Disconnected", "Connection closed. The room may have ended or cleared from memory.");
    }
  };
}

chatForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const text = msgInput.value.trim();
  if (!text || !roomKey || !socket || socket.readyState !== WebSocket.OPEN) return;

  const payload = {
    sender: myNickname,
    text: text,
    time: formatTimeNow()
  };

  try {
    const encrypted = await encryptMessage(roomKey, payload);
    socket.send(JSON.stringify({
      type: "chat",
      iv: encrypted.iv,
      data: encrypted.data
    }));
    addMessageBubble("You", text, payload.time, true);
    msgInput.value = "";
    msgInput.focus();
  } catch (err) {
    addSystemNote("Could not encrypt or send message.");
  }
});

deleteChatBtn.addEventListener("click", function () {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: "clearChat" }));
  }
});

destroyBtn.addEventListener("click", function () {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: "destroyRoom" }));
  }
});

copyIdBtn.addEventListener("click", function () {
  copyTextSafe(copyIdBtn, roomId, "Copied");
});

copyLinkBtn.addEventListener("click", function () {
  const inviteLink = window.location.origin + "/room.html?id=" + roomId + "#" + keyText;
  copyTextSafe(copyLinkBtn, inviteLink, "Copied!");
});

startRoom();