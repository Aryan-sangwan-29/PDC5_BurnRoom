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

const params = new URLSearchParams(window.location.search);
if (params.get("tab") === "join" || (params.get("id") && window.location.hash)) {
  switchTab("join", false);
}

function showError(message) {
  createError.textContent = message;
  if (message) {
    createError.hidden = false;
  } else {
    createError.hidden = true;
  }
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

createForm.addEventListener("submit", function (event) {
  event.preventDefault();
  showError("");

  if (typeof isCryptoReady !== "function") {
    showError("crypto.js did not load. Please check the file.");
    return;
  }

  if (!isCryptoReady()) {
    showError("Open this app on http://localhost or https://.");
    return;
  }

  const nickname = createNick.value.trim();
  if (!nickname) {
    showError("Please enter your name.");
    return;
  }

  createBtn.disabled = true;
  createBtn.textContent = "Creating...";

  const roomId = generateRoomId();
  const keyText = generateRoomKeyText();

  sessionStorage.setItem("burnRoomNick", nickname);
  sessionStorage.setItem("burnRoomHost", JSON.stringify({
    roomId: roomId,
    maxUsers: selectedMaxUsers,
    durationMinutes: selectedDuration
  }));

  window.location.href = "room.html?id=" + roomId + "#" + keyText;
});