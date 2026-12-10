import { useState } from "react";
import { apiRequest } from "./api.js";

export default function AuthGate({ onAuthenticated, initialError = "" }) {
  const [mode, setMode] = useState("login");
  const [displayName, setDisplayName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Sunday market");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = mode === "register"
        ? { display_name: displayName, workspace_name: workspaceName, email, password }
        : { email, password };
      const result = await apiRequest(`/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      onAuthenticated(result.user);
    } catch (requestError) {
      setError(requestError.message || "We couldn't sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setError("");
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <a className="brand auth-brand" href="#home">
          <span className="brand-mark" aria-hidden="true">H</span>
          <span className="brand-name">hisab<span>.</span></span>
        </a>
        <div className="eyebrow">{mode === "register" ? "YOUR ORDER BOOK STARTS HERE" : "WELCOME BACK"}</div>
        <h1 id="auth-title">{mode === "register" ? "Make room for clarity." : "Your group, in order."}</h1>
        <p className="auth-description">
          {mode === "register"
            ? "Create a secure workspace for your market run."
            : "Sign in to pick up where your group left off."}
        </p>
        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && (
            <>
              <label>Full name<input autoComplete="name" required maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
              <label>Workspace name<input autoComplete="organization" required maxLength={100} value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} /></label>
            </>
          )}
          <label>Email<input type="email" autoComplete="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Password<input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={mode === "register" ? 12 : 1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
            {mode === "register" && <small>Use at least 12 characters.</small>}
          </label>
          {error && <div className="dialog-error" role="alert">{error}</div>}
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "register" ? "Create workspace" : "Sign in"}
          </button>
        </form>
        <p className="auth-switch">
          {mode === "register" ? "Already have an account?" : "New to Hisab?"}{" "}
          <button type="button" onClick={() => changeMode(mode === "register" ? "login" : "register")}>
            {mode === "register" ? "Sign in" : "Create an account"}
          </button>
        </p>
        <p className="auth-privacy">Chat exports are parsed in this browser. If linked, available WhatsApp text and sender/chat names are kept in your workspace inbox until imported or dismissed. Assistant questions and relevant saved orders are sent to the configured AI provider and are not stored by Hisab.</p>
      </section>
    </main>
  );
}

