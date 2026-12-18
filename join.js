const joinForm = document.getElementById("joinForm");
const roomInput = document.getElementById("roomInput");
const joinNick = document.getElementById("joinNick");
const safetyInput = document.getElementById("safetyInput");
const inviteHint = document.getElementById("inviteHint");
const joinError = document.getElementById("joinError");
const joinBtn = document.getElementById("joinBtn");
const params = new URLSearchParams(window.location.search);
const urlRoomId = (params.get("id") || "").toLowerCase();
const urlKeyText = window.location.hash ? window.location.hash.slice(1) : "";

if (urlRoomId && urlKeyText) {
  roomInput.value = urlRoomId;
  inviteHint.hidden = false;
  joinNick.focus();
}

function showJoinError(message) {
  joinError.textContent = message;
  joinError.hidden = !message;
}

function parseRoomInput(rawText) {
  const text = rawText.trim();

  if (text.indexOf("http://") === 0 || text.indexOf("https://") === 0) {
    try {
      const parsed = new URL(text);
      const id = (parsed.searchParams.get("id") || "").toLowerCase();
      const key = parsed.hash ? parsed.hash.slice(1) : "";
      return { roomId: id, keyText: key };
    } catch (err) {
      return { roomId: "", keyText: "" };
    }
  }

  if (text.indexOf("#") !== -1) {
    const parts = text.split("#");
    return {
      roomId: parts[0].trim().toLowerCase(),
      keyText: parts[1].trim()
    };
  }

  if (text.toLowerCase() === urlRoomId && urlKeyText) {
    return { roomId: urlRoomId, keyText: urlKeyText };
  }

  return { roomId: text.toLowerCase(), keyText: "" };
}

joinForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  showJoinError("");

  if (typeof isCryptoReady !== "function") {
    showJoinError("crypto.js did not load. Check that crypto.js is saved properly.");
    return;
  }

  if (!isCryptoReady()) {
    showJoinError("Open this app on http://localhost:3000 or https://.");
    return;
  }

  const parsed = parseRoomInput(roomInput.value);
  const nickname = joinNick.value.trim();
  const userSafetyCode = safetyInput.value.replace(/\s+/g, "");

  if (!parsed.roomId || !/^[a-z0-9]{4,16}$/.test(parsed.roomId)) {
    showJoinError("Please enter a valid room ID or invite link.");
    return;
  }
  if (!parsed.keyText) {
    showJoinError("Please paste the full invite link (including #key).");
    return;
  }
  if (!nickname) {
    showJoinError("Please enter your name.");
    return;
  }

  joinBtn.disabled = true;

  try {
    await importRoomKey(parsed.keyText);

    if (userSafetyCode) {
      const expectedCode = await getSafetyCode(parsed.keyText);
      if (userSafetyCode !== expectedCode) {
        throw new Error("Safety code does not match this invite link.");
      }
    }

    sessionStorage.setItem("burnRoomNick", nickname);
    window.location.href = "room.html?id=" + parsed.roomId + "#" + parsed.keyText;
  } catch (err) {
    showJoinError(err.message || "Invalid invite link.");
    joinBtn.disabled = false;
  }
});