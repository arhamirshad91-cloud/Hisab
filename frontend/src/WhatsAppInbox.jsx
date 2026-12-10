import { useEffect, useRef, useState } from "react";
import { apiRequest } from "./api.js";

function formatReceivedAt(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function formatSyncedAt(value) {
  if (!value) return "Not synced yet";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

export default function WhatsAppInbox({ onClose, onImportMessages, onPendingCount }) {
  const dialogRef = useRef(null);
  const messagesRef = useRef([]);
  const inboxInitializedRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const [connection, setConnection] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);

  async function refresh({ quiet = false } = {}) {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (!quiet) {
      setLoading(true);
      setError("");
    }
    try {
      const [currentConnection, inbox] = await Promise.all([
        apiRequest("/whatsapp/connection"),
        apiRequest("/whatsapp/messages?limit=100")
      ]);
      setConnection(currentConnection);
      const previousIds = new Set(messagesRef.current.map((message) => message.id));
      const merged = new Map(messagesRef.current.map((message) => [message.id, message]));
      inbox.items.forEach((message) => merged.set(message.id, message));
      const nextMessages = Array.from(merged.values()).sort(
        (left, right) => new Date(right.received_at) - new Date(left.received_at)
      );
      messagesRef.current = nextMessages;
      setMessages(nextMessages);
      setSelectedIds((current) => {
        if (!inboxInitializedRef.current) return inbox.items.map((message) => message.id);
        const next = new Set(current);
        inbox.items.forEach((message) => {
          if (!previousIds.has(message.id)) next.add(message.id);
        });
        return Array.from(next);
      });
      inboxInitializedRef.current = true;
      setPendingTotal(inbox.pending_count);
      onPendingCount(inbox.pending_count);
    } catch (requestError) {
      setError(requestError.message || "We couldn't load WhatsApp settings.");
    } finally {
      refreshInFlightRef.current = false;
      if (!quiet) setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!["pending", "connected"].includes(connection?.status)) return undefined;
    // Poll both the QR/session state and inbox so new and historical messages
    // appear without a manual refresh. The quiet refresh leaves the dialog stable.
    const interval = window.setInterval(() => refresh({ quiet: true }), 2500);
    return () => window.clearInterval(interval);
  }, [connection?.status]);

  async function loadOlder() {
    const oldest = messagesRef.current.at(-1);
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      const params = new URLSearchParams({
        limit: "100",
        before_received_at: oldest.received_at,
        before_id: oldest.id
      });
      const inbox = await apiRequest(`/whatsapp/messages?${params}`);
      const existingIds = new Set(messagesRef.current.map((message) => message.id));
      const older = inbox.items.filter((message) => !existingIds.has(message.id));
      const nextMessages = [...messagesRef.current, ...older];
      messagesRef.current = nextMessages;
      setMessages(nextMessages);
      setSelectedIds((current) => [...new Set([...current, ...older.map((message) => message.id)])]);
      setPendingTotal(inbox.pending_count);
      onPendingCount(inbox.pending_count);
    } catch (requestError) {
      setError(requestError.message || "We couldn't load older WhatsApp messages.");
    } finally {
      setLoadingOlder(false);
    }
  }

  function removeMessage(messageId) {
    const next = messagesRef.current.filter((message) => message.id !== messageId);
    messagesRef.current = next;
    setMessages(next);
  }

  async function connect(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/whatsapp/connection", { method: "POST" });
      setConnection(result);
      setNotice(result.status === "connected"
        ? "WhatsApp is connected."
        : "Scan the QR code with your WhatsApp Business app.");
    } catch (requestError) {
      setError(requestError.message || "We couldn't start the WhatsApp QR connection.");
    } finally {
      setSaving(false);
    }
  }

  async function resyncHistory() {
    if (!window.confirm(
      "Restart the WhatsApp link and scan a new QR code to request full available history? Pending inbox messages will be kept."
    )) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/whatsapp/connection/resync", { method: "POST" });
      setConnection(result);
      setNotice("Scan the new QR code to request WhatsApp chat history.");
    } catch (requestError) {
      setError(requestError.message || "We couldn't restart WhatsApp history sync.");
    } finally {
      setSaving(false);
    }
  }

  async function dismiss(messageId) {
    setError("");
    try {
      await apiRequest(`/whatsapp/messages/${messageId}`, { method: "DELETE" });
      removeMessage(messageId);
      setSelectedIds((ids) => ids.filter((id) => id !== messageId));
      setPendingTotal((count) => Math.max(0, count - 1));
      onPendingCount((count) => Math.max(0, count - 1));
    } catch (requestError) {
      setError(requestError.message || "We couldn't dismiss that message.");
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect WhatsApp and clear pending inbox messages?")) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest("/whatsapp/connection", { method: "DELETE" });
      setConnection({ connected: false, status: "disconnected" });
      messagesRef.current = [];
      setMessages([]);
      setSelectedIds([]);
      setPendingTotal(0);
      onPendingCount(0);
      setNotice("WhatsApp has been disconnected.");
    } catch (requestError) {
      setError(requestError.message || "We couldn't disconnect WhatsApp.");
    } finally {
      setSaving(false);
    }
  }

  function reviewSelected() {
    const selected = messages.filter((message) => selectedIds.includes(message.id));
    if (!selected.length) {
      setError("Select at least one message to review.");
      return;
    }
    if (selected.length > 500) {
      setError("Review up to 500 messages at a time. Uncheck some messages and continue in another batch.");
      return;
    }
    if (!onImportMessages(selected)) {
      setError("No order details were detected. The messages remain in your WhatsApp inbox.");
    }
  }

  function toggleSelected(messageId) {
    setSelectedIds((ids) => ids.includes(messageId)
      ? ids.filter((id) => id !== messageId)
      : [...ids, messageId]);
  }

  return (
    <dialog
      className="whatsapp-dialog"
      ref={dialogRef}
      aria-labelledby="whatsapp-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClose={onClose}
    >
      <form method="dialog" className="dialog-close-form">
        <button className="dialog-close" aria-label="Close WhatsApp inbox" onClick={onClose}>×</button>
      </form>
      <div className="eyebrow">WHATSAPP BUSINESS QR CONNECTION</div>
      <h2 id="whatsapp-title">WhatsApp inbox</h2>
      <p className="dialog-description">
        Link the WhatsApp Business app on your phone to sync available history and receive new messages live.
        Message text and sender/chat names are stored in your workspace inbox until imported or dismissed. Hisab never sends messages.
      </p>

      {error && <div className="dialog-error" role="alert">{error}</div>}
      {notice && <div className="whatsapp-notice" role="status">{notice}</div>}
      {loading ? (
        <p className="whatsapp-loading">Loading your WhatsApp connection…</p>
      ) : connection?.status === "connected" ? (
        <>
          <div className="whatsapp-connection-card">
            <div>
              <span className="whatsapp-status"><span className="sync-dot" /> Connected</span>
              <strong>{connection.phone_number || "WhatsApp Business account"}</strong>
              <small>Last sync: {formatSyncedAt(connection.last_synced_at)}</small>
            </div>
            <div className="whatsapp-connection-actions">
              <button type="button" className="button button-outline" disabled={saving} onClick={() => refresh()}>
                Refresh
              </button>
              <button type="button" className="button button-outline" disabled={saving} onClick={resyncHistory}>
                Request full history again
              </button>
              <button type="button" className="button button-quiet" disabled={saving} onClick={disconnect}>
                Disconnect
              </button>
            </div>
          </div>

          <div className="whatsapp-inbox-heading">
            <div>
              <h3>Chats for review <span>{pendingTotal}</span></h3>
              <p>
                {pendingTotal > messages.length
                  ? `Showing ${messages.length} of ${pendingTotal} messages. Load older messages to continue browsing.`
                  : "Messages stay here until you import or dismiss them."}
              </p>
            </div>
          </div>
          {connection.history_sync_status === "syncing" && (
            <div className="whatsapp-notice" role="status">
              Syncing chat history{Number.isFinite(connection.history_sync_progress)
                ? ` — ${connection.history_sync_progress}%`
                : ""}. {connection.history_message_count || 0} text messages received so far; new messages will appear automatically.
            </div>
          )}
          {connection.history_sync_status === "paused" && (
            <div className="whatsapp-callout" role="status">
              WhatsApp paused history sync. Messages already received remain available, and live messages will continue to appear.
            </div>
          )}
          {messages.length ? (
            <div className="whatsapp-message-list">
              {messages.map((message) => (
                <article className="whatsapp-message" key={message.id}>
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(message.id)}
                    onChange={() => toggleSelected(message.id)}
                    aria-label={`Select message from ${message.sender_name}`}
                  />
                  <div className="whatsapp-message-copy">
                    <div>
                      <strong>{message.sender_name}</strong>
                      {message.chat_name && <small>in {message.chat_name}</small>}
                      <time>{formatReceivedAt(message.received_at)}</time>
                    </div>
                    <p>{message.body}</p>
                  </div>
                  <button
                    type="button"
                    className="whatsapp-dismiss"
                    aria-label={`Dismiss message from ${message.sender_name}`}
                    onClick={() => dismiss(message.id)}
                  >×</button>
                </article>
              ))}
            </div>
          ) : (
            <div className="whatsapp-empty">{connection.history_sync_status === "syncing"
              ? "Waiting for WhatsApp chat history…"
              : "No messages yet. Existing and new chat text will appear here."}</div>
          )}
          {pendingTotal > messages.length && (
            <button type="button" className="button button-outline" disabled={loadingOlder} onClick={loadOlder}>
              {loadingOlder ? "Loading older messages…" : "Load older messages"}
            </button>
          )}
          <div className="dialog-actions">
            <button type="button" className="button button-quiet" onClick={onClose}>Close</button>
            <button type="button" className="button button-primary" disabled={!selectedIds.length} onClick={reviewSelected}>
              Review {selectedIds.length} selected <span>→</span>
            </button>
          </div>
        </>
      ) : connection?.status === "pending" ? (
        <div className="whatsapp-qr-panel">
          <div className="whatsapp-qr-copy">
            <h3>Scan with WhatsApp Business</h3>
            <ol>
              <li>Open WhatsApp Business on your phone.</li>
              <li>Go to <strong>Linked devices → Link a device</strong>.</li>
              <li>Scan this QR code. Hisab will sync your chats automatically.</li>
            </ol>
            <p>Keep the phone online during the initial sync. The QR connection can expire; refresh it if needed.</p>
          </div>
          {connection.qr_code ? (
            <img className="whatsapp-qr" src={connection.qr_code} alt="WhatsApp Business QR code" />
          ) : (
            <div className="whatsapp-qr-loading">Preparing QR code…</div>
          )}
          <div className="dialog-actions">
            <button type="button" className="button button-quiet" onClick={disconnect}>Cancel</button>
            <button type="button" className="button button-outline" onClick={() => refresh()}>
              Refresh QR
            </button>
          </div>
        </div>
      ) : (
        <form className="whatsapp-setup" onSubmit={connect}>
          <h3>Link WhatsApp Business</h3>
          <p>
            Start a QR session and scan it from <strong>WhatsApp Business → Linked devices</strong>.
            Hisab will read existing and new text chats, but will not send messages.
          </p>
          <div className="whatsapp-callout" role="note">
            This QR connection uses WhatsApp Web’s unofficial protocol. WhatsApp may limit or block automated
            sessions, and your account is not guaranteed to remain connected. Use a dedicated WhatsApp Business
            number for production.
          </div>
          <p className="whatsapp-muted">
            Hisab requests WhatsApp's full available history. WhatsApp may limit what it sends to a linked device.
            Text and message captions are synced; media files, calls, and unsupported message types are skipped.
            Review messages before saving orders.
          </p>
          <div className="dialog-actions">
            <button type="button" className="button button-quiet" onClick={onClose}>Close</button>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? "Starting…" : "Start QR connection"}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
