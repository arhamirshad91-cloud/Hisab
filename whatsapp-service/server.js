import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import QRCode from "qrcode";
import {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";

const app = express();
app.use(express.json({ limit: "1mb" }));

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
  };
}

async function sendCallback(workspaceId, status, messages = [], phoneNumber = null) {
  const response = await fetch(`${hisabApiUrl}/api/v1/whatsapp/qr/webhook`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${hisabServiceToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      workspace_id: workspaceId,
      status,
      phone_number: phoneNumber,
      messages,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Hisab callback failed (${response.status}): ${detail}`);
  }
}

function messageText(message) {
  const content = message.message;
  if (!content) return null;
  if (typeof content.conversation === "string") return content.conversation;
  if (typeof content.extendedTextMessage?.text === "string") {
    return content.extendedTextMessage.text;
  }
  return null;
}

function normalizeMessage(message) {
  if (message.key?.fromMe) return null;
  const body = messageText(message)?.trim();
  if (!body) return null;
  const messageId = message.key?.id;
  const remoteJid = message.key?.remoteJid;
  if (!messageId || !remoteJid) return null;
  const timestamp = Number(message.messageTimestamp);
  if (!Number.isFinite(timestamp)) return null;
  const senderId = message.key?.participant || remoteJid;
  return {
    message_id: messageId,
    sender_id: senderId,
    sender_name: message.pushName || senderId || "WhatsApp contact",
    body,
    received_at: new Date(timestamp * 1000).toISOString(),
  };
}

async function callbackMessages(workspaceId, messages) {
  for (let offset = 0; offset < messages.length; offset += 100) {
    await sendCallback(workspaceId, null, messages.slice(offset, offset + 100));
  }
}

async function createSession(workspaceId) {
  const session = {
    status: "pending",
    qrCode: null,
    phoneNumber: null,
    lastSyncedAt: null,
    client: null,
  };
  sessions.set(workspaceId, session);

  const authDirectory = path.join(sessionDirectory, workspaceId);
  const { state, saveCreds } = await useMultiFileAuthState(authDirectory);
  const { version } = await fetchLatestBaileysVersion();
  const socket = makeWASocket({
    auth: state,
    version,
    printQRInTerminal: false,
    browser: ["Hisab", "Chrome", "1.0"],
  });
  session.client = socket;

  socket.ev.on("creds.update", saveCreds);
  socket.ev.on("messages.upsert", async ({ messages }) => {
    const normalized = messages.map(normalizeMessage).filter(Boolean);
    if (!normalized.length) return;
    try {
      await callbackMessages(workspaceId, normalized);
    } catch (error) {
      console.error(`Message callback failed for ${workspaceId}:`, error);
    }
  });

  socket.ev.on("connection.update", async (update) => {
    if (update.qr) {
      session.status = "pending";
      session.qrCode = await QRCode.toDataURL(update.qr, { width: 280, margin: 1 });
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
