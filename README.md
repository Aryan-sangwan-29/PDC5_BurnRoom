# Burn Room

A simple temporary group chat app where rooms live in RAM and wipe themselves once the timer ends or everyone leaves. No accounts, no passwords, and no database.

Live Link: https://your-project-name.vercel.app

## Problem Statement

A lot of times we just need a quick chat with 2 to 5 people for something short — sharing lab code, college project notes, a link, or temporary details with friends or teammates. Making a whole WhatsApp or Telegram group for a 15-minute talk feels pointless, and later you still have to clean it up, deal with saved numbers, or leave old messages sitting in chat history and cloud backups.

Same issue with random web chat sites: most of them either ask you to sign up or keep logs sitting on a server even after the conversation is done.

## Solution

Burn Room lets you create a temporary room in one click, pick how many people can join (2 to 5), and set a timer (5 to 60 minutes). You share the generated link and people join just by entering a nickname.

Messages get encrypted inside the browser before being sent over WebSocket, and the secret key stays only in the `#` part of the link so the server never receives it. There is no database — active rooms stay in server RAM only. Whenever the timer runs out, the last person closes their tab, or anyone clicks Destroy Room, everything is cleared right away. There is also a Delete Chat button if you just want to clear the screen during the chat.

## Folder Structure

```text
PDC5_BurnRoom/
├── package.json        - project info and ws dependency
├── server.js           - HTTP file server, create API, and WebSocket relay
├── index.html          - main page with Create Room and Join Room tabs
├── join.html           - redirects old join links to the Join tab
├── room.html           - active chat room page
├── style.css           - dark theme layout and responsive styling
├── crypto.js           - AES-256-GCM encryption and safety code helpers
├── create.js           - tab switching and create room form logic
├── join.js             - invite link parsing and join room validation
├── room.js             - live chat, timer, delete chat, and destroy room
├── .gitignore          - skips node_modules and local OS files
└── README.md
```

## How It Works

1. Creating a room: After entering a name, selecting max users (2 to 5), and picking a timer (5 to 60 min), the browser generates a random 6-character room ID and a 256-bit secret key locally. Only the room ID, max user count, and duration are sent to `POST /api/create`. The server stores them in a JavaScript `Map` in RAM and starts a `setTimeout` timer.

2. Invite link and safety code: The browser opens `room.html?id=<roomId>#<secretKey>`. Browsers do not send anything after `#` to the server, so the server only relays encrypted data and never sees the key. An 8-digit safety code (like `4829-1104`) is also made by hashing the key with SHA-256 so people can verify they received the same link.

3. Joining a room: Others either paste the full invite link in the Join Room tab or open the link directly. If no nickname is stored in `sessionStorage` yet, they get redirected to the Join tab with the room ID filled in. The optional safety code check runs locally in the browser before joining.

4. Sending messages: Each message is turned into JSON, encrypted with AES-256-GCM using a fresh 12-byte random IV, and sent over WebSocket. The server broadcasts the encrypted payload to other open sockets in the same room without saving it. Receiving browsers decrypt it and display it with `textContent` so HTML or scripts cannot run.

5. Deleting and closing:
   - `Delete Chat` broadcasts a `clearChat` event and empties the chat box for everyone in the room.
   - `Destroy Room` deletes the room from RAM, stops the timer, closes all socket connections, and clears the nickname from `sessionStorage`.
   - Auto-close triggers when the timer finishes or when the last participant disconnects (user count drops to 0).

## Tech Stack

- Frontend: HTML5, CSS3, Vanilla JavaScript
- Backend: Node.js
- Real-time communication: WebSockets
- Encryption: AES-256-GCM and SHA-256 (client-side)
- Storage: None (in-memory JavaScript `Map` only)

## Modules Used

Node.js built-in modules (`server.js`):
- `http`: creates the HTTP server to serve static files and handle `/api/create`
- `fs`: reads HTML, CSS, and JS files from disk
- `path`: builds safe file paths relative to `server.js`

External npm package (`package.json`):
- `ws` (`^8.18.0`): WebSocket server that relays messages between users in a room

Browser built-in APIs:
- Web Crypto API (`crypto.subtle`, `crypto.getRandomValues`): generates room IDs/keys, creates the safety code, and encrypts/decrypts messages
- WebSocket API: connects the browser to the live Node.js server
- Clipboard API (`navigator.clipboard`): copies the Room ID and invite link
- `URL` and `URLSearchParams`: reads the room ID and parses pasted invite links
- `sessionStorage`: holds the nickname for the current tab until the room closes