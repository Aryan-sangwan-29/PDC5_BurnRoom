# Burn Room

A simple temporary group chat app where rooms live in RAM and wipe themselves once the timer ends or everyone leaves. No accounts, no passwords, and no database.

Live Link: https://pdc5-burnroom-1.onrender.com
## Problem Statement

A lot of times we just need a quick chat with 2 to 5 people for something short — sharing lab code, college project notes, a link, or temporary details with friends or teammates. Making a whole WhatsApp or Telegram group for a 15-minute talk feels pointless, and later you still have to clean it up, deal with saved numbers, or leave old messages sitting in chat history and cloud backups.

Same issue with random web chat sites: most of them either ask you to sign up or keep logs sitting on a server even after the conversation is done.

## Solution

Burn Room lets you create a temporary room in one click, pick how many people can join (2 to 5), and set a timer (5 to 60 minutes). You share the generated link and people join just by entering a nickname.

Messages get encrypted inside the browser before being sent over WebSocket, and the secret key stays only in the `#` part of the link so standard HTTP requests never send it to the server. There is no database — active rooms stay in server RAM only. Whenever the timer runs out, the last person closes their tab, or anyone clicks Destroy Room, everything is cleared right away. There is also a Delete Chat button if you just want to clear the screen during the chat.

## Folder Structure

```text
PDC5_BurnRoom/
├── package.json        - project info and ws dependency
├── package-lock.json   - locked dependency versions
├── server.js           - HTTP server, /api/create, /health, and WebSocket relay
├── .gitignore          - skips node_modules and local OS files
├── README.md           - project documentation
└── public/
    ├── index.html      - main page with Create Room and Join Room tabs
    ├── join.html       - redirects old join links to the Join tab
    ├── room.html       - active chat room page
    ├── style.css       - dark theme layout and responsive styling
    ├── crypto.js       - AES-256-GCM encryption and safety code helpers
    ├── create.js       - tab switching and create room form logic
    ├── join.js         - invite link parsing and join room validation
    └── room.js         - live chat, timer, delete chat, and destroy room
```

## How It Works

1. Open the website and stay on the Create Room tab.
2. Enter your name, pick how many people can join (2 to 5 users), and choose a timer (5, 15, 30, or 60 minutes).
3. Click Create Room to open your chat room. You will see the countdown timer, room ID, and safety code at the top. *(If the server was idle, the first room creation can take around 30–60 seconds to wake up.)*
4. Click Copy Link and send the invite link to the people you want to chat with.
5. Your friends can open the link directly in Chrome or Safari, or go to the Join Room tab and paste the full link there.
6. They just enter their name and click Join Room. If they want to double-check they have the right room, they can also enter the safety code shown on your screen (optional).
7. Once everyone is in, start chatting normally. Messages stay only for that session.
8. If you want to clear all messages from everyone's screen without closing the room, click Delete Chat.
9. When you are done, click Destroy Room to close the room and wipe everything right away. If nobody clicks it, the room still closes on its own when the timer reaches 00:00 or when everyone leaves.

## Tech Stack

- Frontend: HTML5, CSS3, Vanilla JavaScript
- Backend: Node.js
- Real-time communication: WebSockets
- Encryption: AES-256-GCM and SHA-256 (client-side)
- Storage: None (in-memory JavaScript `Map` only)

## Modules Used

Node.js built-in modules (`server.js`):
- `http`: creates the HTTP server to handle `/api/create`, `/health`, and local static files
- `fs`: reads HTML, CSS, and JS files from disk (when running locally)
- `path`: builds safe file paths relative to `server.js`

External npm package (`package.json`):
- `ws`: WebSocket server that relays messages between users in a room

Browser built-in APIs:
- Web Crypto API (`crypto.subtle`, `crypto.getRandomValues`): generates room IDs/keys, creates the safety code, and encrypts/decrypts messages
- WebSocket API: connects the browser to the live Node.js server
- Clipboard API (`navigator.clipboard`): copies the Room ID and invite link
- `URL` and `URLSearchParams`: reads the room ID and parses pasted invite links
- `sessionStorage`: holds the nickname for the current tab until the room closes
