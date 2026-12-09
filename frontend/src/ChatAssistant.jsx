import { useState } from "react";
import { apiRequest } from "./api.js";

export default function ChatAssistant() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendMessage(event) {
    event.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    const history = messages.slice(-8).map(({ role, content }) => ({ role, content }));
    setInput("");
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest("/chat", {
        method: "POST",
        body: JSON.stringify({ message, history })
      });
      setMessages((current) => [
        ...current,
        { role: "user", content: message },
        { role: "assistant", content: result.answer, agent: result.agent }
      ]);
    } catch (requestError) {
      setInput(message);
      setError(requestError.message || "The assistant couldn't answer right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="assistant-widget">
      {isOpen && (
        <section className="assistant-panel" aria-label="Ask Hisab assistant">
          <header className="assistant-header">
            <div><strong>Ask Hisab</strong><small>Order-book assistant</small></div>
            <button type="button" aria-label="Close assistant" onClick={() => setIsOpen(false)}>×</button>
          </header>
          <div className="assistant-messages" aria-live="polite">
            {messages.length === 0 && (
              <p className="assistant-intro">Ask about saved orders, payments, or how to import a chat. I can only read your workspace.</p>
            )}
            {messages.map((entry, index) => (
              <div className={`assistant-message assistant-${entry.role}`} key={`${index}-${entry.role}`}>
                <p>{entry.content}</p>
                {entry.agent && <small>Handled by {entry.agent} specialist</small>}
              </div>
            ))}
            {busy && <p className="assistant-thinking">Checking your order book…</p>}
          </div>
          {error && <div className="assistant-error" role="alert">{error}</div>}
          <form className="assistant-form" onSubmit={sendMessage}>
            <label className="sr-only" htmlFor="assistant-question">Ask a question</label>
            <input id="assistant-question" value={input} onChange={(event) => setInput(event.target.value)} maxLength={4000} placeholder="Who still needs to pay?" disabled={busy} />
            <button className="button button-primary" type="submit" disabled={busy || !input.trim()}>Ask</button>
          </form>
          <p className="assistant-privacy">Your question, recent chat context, and relevant order details go to this service’s configured AI provider. Hisab does not store chat history.</p>
        </section>
      )}
      <button className="assistant-launcher" type="button" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
        {isOpen ? "Close" : "Ask Hisab"}
      </button>
    </div>
  );
}

