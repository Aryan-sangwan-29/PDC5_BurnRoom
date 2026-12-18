const isLocalHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
const API_BASE = isLocalHost ? "" : "https://pdc5-burnroom.onrender.com";

const tabCreateBtn = document.getElementById("tabCreateBtn");
const tabJoinBtn = document.getElementById("tabJoinBtn");
const createPanel = document.getElementById("createPanel");
const joinPanel = document.getElementById("joinPanel");
const howCreateBox = document.getElementById("howCreateBox");
const howJoinBox = document.getElementById("howJoinBox");

const createForm = document.getElementById("createForm");
const createNick = document.getElementById("createNick");
const maxUsersRow = document.getElementById("maxUsersRow");
const durationRow = document.getElementById("durationRow");
const createError = document.getElementById("createError");
const createBtn = document.getElementById("createBtn");

let selectedMaxUsers = 5;
let selectedDuration = 60;

function switchTab(tabName, updateUrl) {
  const showJoin = tabName === "join";

  if (showJoin) {
    tabCreateBtn.classList.remove("tabActive");
    tabJoinBtn.classList.add("tabActive");
    createPanel.hidden = true;
    joinPanel.hidden = false;
    howCreateBox.hidden = true;
    howJoinBox.hidden = false;
  } else {
    tabCreateBtn.classList.add("tabActive");
    tabJoinBtn.classList.remove("tabActive");
    createPanel.hidden = false;
    joinPanel.hidden = true;
    howCreateBox.hidden = false;
    howJoinBox.hidden = true;
  }

  if (updateUrl && !window.location.hash) {
    const newUrl = showJoin ? "index.html?tab=join" : "index.html";
    history.replaceState(null, "", newUrl);
  }
}

tabCreateBtn.addEventListener("click", function () {
  switchTab("create", true);
});

tabJoinBtn.addEventListener("click", function () {
  switchTab("join", true);
});

const initialParams = new URLSearchParams(window.location.search);
if (initialParams.get("tab") === "join" || (initialParams.get("id") && window.location.hash)) {
  switchTab("join", false);
}

function showCreateError(message) {
  createError.textContent = message;
  createError.hidden = !message;
}

function setupOptionButtons(row, onSelect) {
  const buttons = row.querySelectorAll(".optBtn");
  for (let i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener("click", function () {
      for (let j = 0; j < buttons.length; j++) {
        buttons[j].classList.remove("optActive");
      }
      this.classList.add("optActive");
      onSelect(Number(this.getAttribute("data-value")));
    });
  }
}

setupOptionButtons(maxUsersRow, function (value) {
  selectedMaxUsers = value;
});

setupOptionButtons(durationRow, function (value) {
  selectedDuration = value;
});

createForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  showCreateError("");

  if (typeof isCryptoReady !== "function" || !isCryptoReady()) {
    showCreateError("Open this app on http://localhost or https://.");
    return;
  }

  const nickname = createNick.value.trim();
  if (!nickname) {
    showCreateError("Please enter your name.");
    return;
  }

  createBtn.disabled = true;
  createBtn.textContent = "Creating...";

  const wakeTimer = setTimeout(function () {
    createBtn.textContent = "Waking up server, please wait...";
  }, 3500);

  const roomId = generateRoomId();
  const keyText = generateRoomKeyText();

  try {
    const response = await fetch(API_BASE + "/api/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId: roomId,
        maxUsers: selectedMaxUsers,
        durationMinutes: selectedDuration
      })
    });

    const data = await response.json();
    clearTimeout(wakeTimer);

    if (!response.ok || !data.ok) {
      showCreateError(data.error || "Could not create room. Please try again.");
      createBtn.disabled = false;
      createBtn.textContent = "Create Room";
      return;
    }

    sessionStorage.setItem("burnRoomNick", nickname);
    sessionStorage.removeItem("burnRoomHost");
    window.location.href = "room.html?id=" + roomId + "#" + keyText;
  } catch (err) {
    clearTimeout(wakeTimer);
    showCreateError("Could not reach server. Please try again in a few seconds.");
    createBtn.disabled = false;
    createBtn.textContent = "Create Room";
  }
});