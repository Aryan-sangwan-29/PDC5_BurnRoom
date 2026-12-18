function isCryptoReady() {
  return Boolean(window.crypto && window.crypto.subtle);
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary = binary + String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(text) {
  let base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 = base64 + "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
//room id
function generateRoomId() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const random = new Uint8Array(6);
  crypto.getRandomValues(random);
  let id = "";
  for (let i = 0; i < random.length; i++) {
    id = id + chars[random[i] % chars.length];
  }
  return id;
}

function generateRoomKeyText() {
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  return bytesToBase64Url(keyBytes);
}

async function importRoomKey(keyText) {
  const keyBytes = base64UrlToBytes(keyText);
  if (keyBytes.length !== 32) {
    throw new Error("Invalid secret key length.");
  }
  return await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

async function getSafetyCode(keyText) {
  const keyBytes = base64UrlToBytes(keyText);
  const hashBuffer = await crypto.subtle.digest("SHA-256", keyBytes);
  const view = new DataView(hashBuffer);
  const part1 = String(view.getUint16(0, false) % 10000).padStart(4, "0");
  const part2 = String(view.getUint16(2, false) % 10000).padStart(4, "0");
  return part1 + "-" + part2;
}

async function encryptMessage(key, dataObject) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const encoded = new TextEncoder().encode(JSON.stringify(dataObject));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    key,
    encoded
  );

  return {
    iv: bytesToBase64Url(iv),
    data: bytesToBase64Url(new Uint8Array(encrypted))
  };
}

async function decryptMessage(key, ivText, cipherText) {
  const iv = base64UrlToBytes(ivText);
  const cipherBytes = base64UrlToBytes(cipherText);

  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv },
    key,
    cipherBytes
  );

  const jsonText = new TextDecoder().decode(plainBuffer);
  return JSON.parse(jsonText);
}