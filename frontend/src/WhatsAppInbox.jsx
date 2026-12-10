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
  const [connection, setConnection] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);

  async function refreshConnection() {
    const currentConnection = await apiRequest("/whatsapp/connection");
    setConnection(currentConnection);
    return currentConnection;
  }

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const [currentConnection, inbox] = await Promise.all([
        apiRequest("/whatsapp/connection"),
        apiRequest("/whatsapp/messages?limit=100")
      ]);
      setConnection(currentConnection);
      setMessages(inbox.items);
      setSelectedIds(inbox.items.map((message) => message.id));
      setPendingTotal(inbox.pending_count);
      onPendingCount(inbox.pending_count);
    } catch (requestError) {
      setError(requestError.message || "We couldn't load WhatsApp settings.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (connection?.status !== "pending") return undefined;
    const interval = window.setInterval(async () => {
      try {
        await refreshConnection();
      } catch (requestError) {
        setError(requestError.message || "We couldn't check the QR connection.");
      }
    }, 2000);
    return () => window.clearInterval(interval);
  }, [connection?.status]);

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

  async function dismiss(messageId) {
    setError("");
    try {
      await apiRequest(`/whatsapp/messages/${messageId}`, { method: "DELETE" });
      setMessages((items) => items.filter((message) => message.id !== messageId));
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
        Link the WhatsApp Business app on your phone, then review new and existing chats before saving orders.
        Hisab never sends messages.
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
              <button type="button" className="button button-outline" disabled={saving} onClick={refresh}>
                Refresh
              </button>
              <button type="button" className="button button-quiet" disabled={saving} onClick={disconnect}>
                Disconnect
              </button>
            </div>
          </div>

          <div className="whatsapp-inbox-heading">
            <div>
              <h3>New messages <span>{pendingTotal}</span></h3>
              <p>
                {pendingTotal > messages.length
                  ? `Showing the latest ${messages.length}. Import or dismiss these to see older messages.`
                  : "Messages stay here until you import or dismiss them."}
              </p>
            </div>
          </div>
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
                    <div><strong>{message.sender_name}</strong><time>{formatReceivedAt(message.received_at)}</time></div>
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
            <div className="whatsapp-empty">No messages yet. Existing and new chat text will appear here.</div>
          )}
          <div className="dialog-actions">
            <button type="button" className="button button-quiet" onClick={onClose}>Close</button>
            <button type="button" className="button button-primary" disabled={!selectedIds.length} onClick={reviewSelected}>
              Review selected <span>→</span>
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
            <button type="button" className="button button-outline" onClick={refreshConnection}>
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
            Existing chat history is fetched during the initial sync. Media, calls, disappearing messages,
            and unsupported message types are skipped. Review messages before saving orders.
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
