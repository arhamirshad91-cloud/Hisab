import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import pino from "pino";
import QRCode from "qrcode";
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  normalizeMessageContent,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";

const app = express();
app.use(express.json({ limit: "3mb" }));

const serviceToken = process.env.WHATSAPP_SERVICE_TOKEN;
const hisabApiUrl = process.env.HISAB_API_URL;
const hisabServiceToken = process.env.HISAB_SERVICE_TOKEN;
const sessionDirectory = process.env.SESSION_DIRECTORY || "/app/sessions";
const port = Number(process.env.PORT || 3000);

if (!serviceToken || !hisabApiUrl || !hisabServiceToken) {
  throw new Error(
    "WHATSAPP_SERVICE_TOKEN, HISAB_API_URL, and HISAB_SERVICE_TOKEN are required."
  );
}

const sessions = new Map();

function authorize(request, response, next) {
  if (request.get("authorization") !== `Bearer ${serviceToken}`) {
    response.status(401).json({ detail: "The WhatsApp session service token is invalid." });
    return;
  }
  next();
}

function sessionResponse(session) {
  return {
    status: session.status,
    qr_code: session.status === "pending" ? session.qrCode : null,
    phone_number: session.phoneNumber,
    last_synced_at: session.lastSyncedAt,
    history_sync_status: session.historySyncStatus,
    history_sync_progress: session.historySyncProgress,
    history_message_count: session.historyMessageCount,
  };
}

async function sendCallback(workspaceId, status, messages = [], phoneNumber = null) {
  const body = JSON.stringify({
    workspace_id: workspaceId,
    status,
    phone_number: phoneNumber,
    messages,
  });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(`${hisabApiUrl}/api/v1/whatsapp/qr/webhook`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${hisabServiceToken}`,
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) return;
      if (response.status < 500 && response.status !== 429) {
        throw new Error(`Hisab callback failed (${response.status}).`);
      }
      if (attempt === 3) {
        throw new Error(`Hisab callback failed (${response.status}).`);
      }
    } catch (error) {
      if (attempt === 3 || (error instanceof Error && error.message.startsWith("Hisab callback failed (4"))) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt)));
  }
}

function messageText(message) {
  const content = normalizeMessageContent(message.message);
  if (!content) return null;
  if (typeof content.conversation === "string") return content.conversation;
  if (typeof content.extendedTextMessage?.text === "string") {
    return content.extendedTextMessage.text;
  }
  for (const key of ["imageMessage", "videoMessage", "documentMessage"]) {
    if (typeof content[key]?.caption === "string") return content[key].caption;
  }
  const interactiveText =
    content.buttonsResponseMessage?.selectedDisplayText ||
    content.templateButtonReplyMessage?.selectedDisplayText ||
    content.listResponseMessage?.title ||
    content.listResponseMessage?.description;
  if (typeof interactiveText === "string") return interactiveText;
  return null;
}

function normalizeMessage(message, session) {
  const body = messageText(message)?.trim().slice(0, 16_384);
  if (!body) return null;
  const messageId = message.key?.id;
  const remoteJid = message.key?.remoteJid;
  if (!messageId || !remoteJid || remoteJid === "status@broadcast") return null;
  const timestamp = Number(message.messageTimestamp);
  if (!Number.isFinite(timestamp) || remoteJid.endsWith("@newsletter")) return null;
  const senderId = message.key?.participant || (message.key?.fromMe ? null : remoteJid);
  return {
    message_id: messageId,
    chat_id: remoteJid.slice(0, 128),
    chat_name: (session.chatNames.get(remoteJid) || session.contactNames.get(remoteJid) || null)?.slice(0, 120),
    sender_id: senderId?.slice(0, 128) || null,
    sender_name: message.key?.fromMe
      ? "You"
      : (message.pushName || session.contactNames.get(senderId) || senderId || "WhatsApp contact").slice(0, 120),
    body,
    received_at: new Date(timestamp * 1000).toISOString(),
  };
}

async function callbackMessages(workspaceId, messages) {
  const unique = Array.from(new Map(messages.map((message) => [message.message_id, message])).values());
  for (let offset = 0; offset < unique.length; offset += 100) {
    await sendCallback(workspaceId, null, unique.slice(offset, offset + 100));
  }
}

async function createSession(workspaceId) {
  const session = {
    status: "pending",
    qrCode: null,
    phoneNumber: null,
    lastSyncedAt: null,
    historySyncStatus: "syncing",
    historySyncProgress: null,
    historyMessageCount: 0,
    historySyncFinished: false,
    historyBatchesInFlight: 0,
    historySyncFailed: false,
    chatNames: new Map(),
    contactNames: new Map(),
    client: null,
  };
  sessions.set(workspaceId, session);

  const authDirectory = path.join(sessionDirectory, workspaceId);
  const { state, saveCreds } = await useMultiFileAuthState(authDirectory);
  const { version } = await fetchLatestBaileysVersion();
  const socket = makeWASocket({
    auth: state,
    version,
    // Keep warnings visible so connection failures do not look like an endless
    // "Preparing QR" state in the inbox.
    logger: pino({ level: "warn" }),
    printQRInTerminal: false,
    // WhatsApp rejects the Desktop sub-platform for fresh linked-device
    // registration on current Baileys builds. Chrome still supports history
    // sync and allows the pairing QR flow to complete.
    browser: Browsers.macOS("Chrome"),
    syncFullHistory: true,
    shouldSyncHistoryMessage: () => true,
  });
  session.client = socket;

  socket.ev.on("creds.update", saveCreds);
  function rememberChats(chats = []) {
    for (const chat of chats) {
      if (chat.id && (chat.name || chat.displayName)) {
        session.chatNames.set(chat.id, chat.name || chat.displayName);
      }
    }
  }
  function rememberContacts(contacts = []) {
    for (const contact of contacts) {
      const name = contact.name || contact.notify || contact.verifiedName;
      if (name) {
        if (contact.id) session.contactNames.set(contact.id, name);
        if (contact.lid) session.contactNames.set(contact.lid, name);
        if (contact.phoneNumber) session.contactNames.set(contact.phoneNumber, name);
      }
    }
  }
  async function forwardMessages(messages, source) {
    const normalized = messages.map((message) => normalizeMessage(message, session)).filter(Boolean);
    if (!normalized.length) return true;
    try {
      await callbackMessages(workspaceId, normalized);
      session.lastSyncedAt = new Date().toISOString();
      if (source === "history") session.historyMessageCount += normalized.length;
      return true;
    } catch (error) {
      console.error(`${source} message callback failed for ${workspaceId}:`, error);
      return false;
    }
  }

  socket.ev.on("messaging-history.set", async ({ chats, contacts, messages, progress, isLatest }) => {
    rememberChats(chats);
    rememberContacts(contacts);
    session.historySyncStatus = "syncing";
    if (Number.isFinite(progress)) session.historySyncProgress = progress;
    session.historyBatchesInFlight += 1;
    try {
      if (!(await forwardMessages(messages, "history"))) session.historySyncFailed = true;
    } finally {
      session.historyBatchesInFlight -= 1;
    }
    if (isLatest || progress === 100) session.historySyncFinished = true;
    if (session.historySyncFinished && session.historyBatchesInFlight === 0) {
      session.historySyncStatus = session.historySyncFailed ? "paused" : "complete";
      if (!session.historySyncFailed) session.historySyncProgress = 100;
    }
  });

  socket.ev.on("messaging-history.status", ({ status, explicit }) => {
    if (status === "complete") {
      session.historySyncFinished = true;
      if (session.historyBatchesInFlight === 0) {
        session.historySyncStatus = session.historySyncFailed ? "paused" : "complete";
        if (!session.historySyncFailed) session.historySyncProgress = 100;
      }
    } else if (status === "paused") {
      session.historySyncStatus = explicit ? "paused" : "syncing";
    }
  });

  socket.ev.on("messages.upsert", async ({ messages, requestId }) => {
    // Placeholder-resend events are not ordinary live chat messages.
    if (requestId) return;
    await forwardMessages(messages, "live");
  });
  socket.ev.on("chats.upsert", rememberChats);
  socket.ev.on("contacts.upsert", rememberContacts);

  socket.ev.on("connection.update", async (update) => {
    if (update.connection) console.info(`WhatsApp ${update.connection} for ${workspaceId}.`);
    if (update.qr) {
      session.status = "pending";
      session.qrCode = await QRCode.toDataURL(update.qr, { width: 280, margin: 1 });
      console.info(`WhatsApp QR ready for ${workspaceId}.`);
    }
    if (update.connection === "open") {
      session.status = "connected";
      session.qrCode = null;
      session.phoneNumber = socket.user?.id?.split("@")[0] || null;
      session.lastSyncedAt = new Date().toISOString();
      try {
        await sendCallback(workspaceId, "connected", [], session.phoneNumber);
      } catch (error) {
        console.error(`Ready callback failed for ${workspaceId}:`, error);
      }
    }
    if (update.connection === "close") {
      const reason = update.lastDisconnect?.error?.output?.statusCode;
      const error = update.lastDisconnect?.error;
      const errorMessage = error?.stack || error?.message || "unknown connection error";
      console.warn(`WhatsApp connection closed for ${workspaceId} (code ${reason ?? "unknown"}): ${errorMessage}`);
      if (reason === DisconnectReason.loggedOut) {
        session.status = "failed";
        session.qrCode = null;
        try {
          await sendCallback(workspaceId, "failed");
        } catch (error) {
          console.error(`Failure callback failed for ${workspaceId}:`, error);
        }
      } else {
        session.status = "pending";
        session.qrCode = null;
        setTimeout(async () => {
          if (sessions.get(workspaceId) === session) {
            await createSession(workspaceId);
          }
        }, 1500);
      }
    }
  });

  return session;
}

app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.get("/sessions/:workspaceId", authorize, (request, response) => {
  const session = sessions.get(request.params.workspaceId);
  response.json(session ? sessionResponse(session) : { status: "disconnected" });
});

app.post("/sessions/:workspaceId/start", authorize, async (request, response) => {
  const workspaceId = request.params.workspaceId;
  let session = sessions.get(workspaceId);
  if (!session || session.status === "failed") {
    try {
      session = await createSession(workspaceId);
    } catch (error) {
      console.error(`Session creation failed for ${workspaceId}:`, error);
      response.status(502).json({ detail: "The WhatsApp session could not be started." });
      return;
    }
  }
  response.status(201).json(sessionResponse(session));
});

app.post("/sessions/:workspaceId/resync", authorize, async (request, response) => {
  const workspaceId = request.params.workspaceId;
  const existing = sessions.get(workspaceId);
  sessions.delete(workspaceId);
  if (existing?.client) existing.client.end(new Error("Restarting WhatsApp history sync"));
  await fs.rm(path.join(sessionDirectory, workspaceId), { recursive: true, force: true });
  try {
    const session = await createSession(workspaceId);
    response.status(201).json(sessionResponse(session));
  } catch (error) {
    console.error(`WhatsApp history resync failed for ${workspaceId}:`, error);
    sessions.delete(workspaceId);
    response.status(502).json({ detail: "The WhatsApp history sync could not be restarted." });
  }
});

app.delete("/sessions/:workspaceId", authorize, async (request, response) => {
  const workspaceId = request.params.workspaceId;
  const session = sessions.get(workspaceId);
  if (session?.client) {
    session.client.end(new Error("Disconnected by Hisab"));
  }
  sessions.delete(workspaceId);
  await fs.rm(path.join(sessionDirectory, workspaceId), {
    recursive: true,
    force: true,
  });
  response.status(204).end();
});

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(500).json({ detail: "WhatsApp session service failed." });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`WhatsApp session service listening on ${port}`);
});
