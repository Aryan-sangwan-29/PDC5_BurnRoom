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

//switch tab 

function switchTab(tabName, updateUrl) {
  const showJoin = tabName === "join";

  tabCreateBtn.classList.toggle("tabActive", !showJoin);
  tabJoinBtn.classList.toggle("tabActive", showJoin);
  createPanel.hidden = showJoin;
  joinPanel.hidden = !showJoin;
  howCreateBox.hidden = showJoin;
  howJoinBox.hidden = !showJoin;

  if (updateUrl && !window.location.hash) {
    const targetUrl = showJoin ? "index.html?tab=join" : "index.html";
    history.replaceState(null, "", targetUrl);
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

function setupButtons(row, onSelect) {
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

setupButtons(maxUsersRow, function (value) {
  selectedMaxUsers = value;
});

setupButtons(durationRow, function (value) {
  selectedDuration = value;
});

createForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  showCreateError("");

  if (typeof isCryptoReady !== "function") {
    showCreateError("crypto.js did not load. Check that crypto.js is saved properly.");
    return;
  }

  if (!isCryptoReady()) {
    showCreateError("Open this app on http://localhost:3000 or https://.");
    return;
  }

  const nickname = createNick.value.trim();
  if (!nickname) {
    showCreateError("Please enter your name.");
    return;
  }

  createBtn.disabled = true;
  createBtn.textContent = "Creating...";

  try {
    const roomId = generateRoomId();
    const keyText = generateRoomKeyText();

    const response = await fetch("/api/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId: roomId,
        maxUsers: selectedMaxUsers,
        durationMinutes: selectedDuration
      })
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not create room.");
    }

    sessionStorage.setItem("burnRoomNick", nickname);
    window.location.href = "room.html?id=" + roomId + "#" + keyText;
  } catch (err) {
    showCreateError(err.message || "Could not reach server. Make sure node server.js is running.");
    createBtn.disabled = false;
    createBtn.textContent = "Create Room";
  }
});