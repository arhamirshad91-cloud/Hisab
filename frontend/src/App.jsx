import { useEffect, useRef, useState } from "react";
import AuthGate from "./AuthGate.jsx";
import ChatAssistant from "./ChatAssistant.jsx";
import WhatsAppInbox from "./WhatsAppInbox.jsx";
import { apiBlob, apiRequest } from "./api.js";

const avatarColors = ["", "avatar-1", "avatar-2", "avatar-3", "avatar-4"];
const emptySummary = { order_count: 0, paid_count: 0, unpaid_count: 0, collected: 0, outstanding: 0 };

function Icon({ children, className = "" }) {
  return <svg className={className} viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
}

function money(amount) {
  return `Rs ${Number(amount).toLocaleString("en-PK")}`;
}

function parseChat(text) {
  const results = [];
  const lines = text.split(/\r?\n/);
  const messageStart = /^\s*(?:\[[^\]]+\]\s*)?\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}\s*(?:am|pm)?\s*-\s*/i;
  const senderPattern = /^(.*?):\s*(.*)$/;
  const amountPattern = /(?:rs\.?|pkr|rupees?|rup(?:ay|e)s?)\s*([0-9][0-9,]*)|([0-9][0-9,]*)\s*(?:rs\.?|pkr|rupees?|rup(?:ay|e)s?)/i;
  const paidPattern = /\b(paid|bhej\s*(?:diye|diye hain|diye hen|kar diye)|transfer\s*(?:kar\s*)?(?:diya|kardiya)|cash\s*(?:diya|paid)|payment\s*(?:done|sent)|advance\s*(?:diya|bheja))\b/i;
  const orderPattern = /\b(chahiye|mangwa(?:na|do|dena)|le\s*(?:a|ana|aana)|la\s*(?:a|ana|dena)|order|kg|kilo|gram|g(?:rams?)?\b|lit(?:re|er)|dozen|packet|pcs|pieces|bread|doodh|sabzi|tamatar|piyaz|aloo|anda|anday|chicken|kela|dahi|cheeni|chai|atta|fruit|milk|eggs|tomato|onion|potato)\b/i;
  let activeSender = "";
  let activeMessage = "";

  function consume(sender, message) {
    if (!sender || !message || /^\s*</.test(message)) return;
    const cleanedSender = sender.trim().replace(/^\+?\d[\d\s()-]{7,}\s*/, "") || sender.trim();
    const isOrder = orderPattern.test(message);
    const amountMatch = message.match(amountPattern);
    const amount = amountMatch ? Number((amountMatch[1] || amountMatch[2]).replace(/,/g, "")) : 0;
    const paid = paidPattern.test(message);
    if (!isOrder && !(amount > 0)) return;

    let item = message
      .replace(amountPattern, "")
      .replace(/\b(?:paid|bhej\s*(?:diye|diye hain|diye hen)|transfer\s*(?:kar\s*)?(?:diya|kardiya)|cash\s*(?:diya|paid)|payment\s*(?:done|sent)|advance\s*(?:diya|bheja))\b/ig, "")
      .replace(/\s+/g, " ").replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, "");
    if (!item) item = "Order from WhatsApp chat";
    results.push({
      id: `import-${Date.now()}-${results.length}`,
      name: cleanedSender || "Unknown member",
      phone: "Imported from chat",
      item: item.slice(0, 120),
      amount,
      paid,
      added: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    });
  }

  for (const rawLine of lines) {
    if (messageStart.test(rawLine)) {
      if (activeMessage) consume(activeSender, activeMessage);
      const content = rawLine.replace(messageStart, "");
      const match = content.match(senderPattern);
      activeSender = match ? match[1] : "";
      activeMessage = match ? match[2] : "";
    } else if (activeMessage && rawLine.trim()) {
      activeMessage += ` ${rawLine.trim()}`;
    } else if (rawLine.trim()) {
      const match = rawLine.match(senderPattern);
      if (match) consume(match[1], match[2]);
    }
  }
  if (activeMessage) consume(activeSender, activeMessage);

  const unique = new Map();
  for (const order of results) {
    const key = `${order.name.toLocaleLowerCase()}|${order.item.toLocaleLowerCase()}`;
    if (!unique.has(key)) unique.set(key, order);
  }
  return Array.from(unique.values());
}

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [orders, setOrders] = useState([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [summary, setSummary] = useState(emptySummary);
  const [unpaidPeople, setUnpaidPeople] = useState([]);
  const [dataVersion, setDataVersion] = useState(0);
  const [orderPage, setOrderPage] = useState(0);
  const [isSavingOrders, setIsSavingOrders] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState("");
  const [query, setQuery] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [chatText, setChatText] = useState("");
  const [pendingOrders, setPendingOrders] = useState([]);
  const [reviewRows, setReviewRows] = useState([]);
  const [dialogError, setDialogError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
  const [whatsAppPendingCount, setWhatsAppPendingCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState("Connecting…");
  const [toastMessage, setToastMessage] = useState("");
  const importDialogRef = useRef(null);
  const reviewDialogRef = useRef(null);
  const ordersSectionRef = useRef(null);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    apiRequest("/auth/me")
      .then((result) => {
        if (active) setUser(result);
      })
      .catch((error) => {
        if (active && error.status !== 401) {
          setAuthError("Hisab could not reach the backend. Check that the API service is running.");
        }
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    setSyncStatus("Loading workspace…");
    const params = new URLSearchParams({
      q: searchTerm,
      payment: statusFilter,
      limit: String(orderPageSize),
      offset: String(orderPage * orderPageSize)
    });
    Promise.all([
      apiRequest(`/orders?${params}`),
      apiRequest("/summary"),
      apiRequest("/orders?payment=unpaid&limit=3")
    ])
      .then(([page, totals, unpaid]) => {
        if (!active) return;
        setOrders(page.items);
        setOrdersTotal(page.total);
        setSummary(totals);
        setUnpaidPeople(unpaid.items);
        setSyncStatus("Connected");
      })
      .catch((error) => {
        if (active) {
          if (error.status === 401) {
            setUser(null);
            setOrders([]);
            setOrdersTotal(0);
            setSummary(emptySummary);
            setUnpaidPeople([]);
          } else {
            setSyncStatus("Connection issue");
            setToastMessage(error.message || "Could not load your workspace data.");
          }
        }
      });
    return () => { active = false; };
  }, [user, searchTerm, statusFilter, orderPage, dataVersion]);

  const visibleOrders = orders;
  const paidTotal = summary.collected;
  const outstanding = summary.outstanding;
  const orderPageSize = 50;
  const orderPageCount = Math.max(1, Math.ceil(ordersTotal / orderPageSize));
  const firstVisibleOrder = ordersTotal ? orderPage * orderPageSize + 1 : 0;
  const lastVisibleOrder = Math.min((orderPage + 1) * orderPageSize, ordersTotal);
  const firstName = user?.display_name.split(/\s+/)[0] || "there";
  const workspaceName = user?.workspace_name || "Your workspace";
  const currentDate = new Intl.DateTimeFormat("en-PK", {
    weekday: "long", day: "numeric", month: "long"
  }).format(new Date());

  useEffect(() => {
    if (isImportOpen && !importDialogRef.current?.open) importDialogRef.current?.showModal();
    if (!isImportOpen && importDialogRef.current?.open) importDialogRef.current.close();
  }, [isImportOpen]);

  useEffect(() => {
    if (isReviewOpen && !reviewDialogRef.current?.open) reviewDialogRef.current?.showModal();
    if (!isReviewOpen && reviewDialogRef.current?.open) reviewDialogRef.current.close();
  }, [isReviewOpen]);

  useEffect(() => {
    if (!toastMessage) return undefined;
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(""), 2800);
    return () => window.clearTimeout(toastTimerRef.current);
  }, [toastMessage]);

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  useEffect(() => {
    function handleShortcut(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("order-search")?.focus();
      }
    }
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  function notify(message) {
    setToastMessage(message);
  }

  function acceptAuthenticatedUser(authenticatedUser) {
    setOrders([]);
    setOrdersTotal(0);
    setSummary(emptySummary);
    setUnpaidPeople([]);
    setOrderPage(0);
    setUser(authenticatedUser);
  }

  function openImport() {
    setDialogError("");
    setIsImportOpen(true);
  }

  function showUnpaid() {
    setStatusFilter("unpaid");
    setOrderPage(0);
    ordersSectionRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  function handleParseChat() {
    const found = parseChat(chatText);
    if (!found.length) {
      setDialogError("We couldn’t spot any orders. Try including a person name and item, for example: “Zara: 2 kg tamatar, Rs 300”.");
      return;
    }
    setPendingOrders(found);
    setReviewRows(found.map((order) => ({ ...order })));
    setReviewError("");
    setIsImportOpen(false);
    setIsReviewOpen(true);
  }

  function handleImportWhatsAppMessages(messages) {
    const found = messages.flatMap((message) => {
      const receivedAt = new Date(message.received_at);
      const date = `${receivedAt.getMonth() + 1}/${receivedAt.getDate()}/${String(receivedAt.getFullYear()).slice(-2)}`;
      const time = receivedAt.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit"
      });
      return parseChat(`${date}, ${time} - ${message.sender_name}: ${message.body}`)
        .map((order) => ({ ...order, whatsAppMessageId: message.id }));
    });
    if (!found.length) {
      return false;
    }
    setPendingOrders(found);
    setReviewRows(found.map((order) => ({ ...order })));
    setReviewError("");
    setIsWhatsAppOpen(false);
    setIsReviewOpen(true);
    return true;
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setDialogError("That file is over 2 MB. Please choose a smaller chat export.");
      event.target.value = "";
      return;
    }
    try {
      setChatText(await file.text());
      setDialogError("");
    } catch (error) {
      setDialogError("We couldn’t read that file. Please paste the chat text instead.");
      console.error("Could not read the selected WhatsApp export.", error);
    }
  }

  function updateReviewRow(index, key, value) {
    setReviewRows((rows) => rows.map((row, rowIndex) =>
      rowIndex === index ? { ...row, [key]: value } : row
    ));
  }

  async function handleAddOrders() {
    const parsedOrders = reviewRows.map((row, index) => ({
      person: row.name.trim(),
      item: row.item.trim(),
      amount: row.amount === "" ? 0 : Number(row.amount),
      index
    }));
    const invalid = parsedOrders.some((order) =>
      !order.person || !order.item || !Number.isInteger(order.amount) || order.amount < 0
    );
    if (invalid) {
      setReviewError("Each order needs a person, item, and valid non-negative amount (use 0 if unknown).");
      return;
    }
    setIsSavingOrders(true);
    try {
      const orderRows = parsedOrders.map((row) => ({
        name: row.person,
        item: row.item,
        amount: row.amount,
        paid: Boolean(pendingOrders[row.index]?.paid)
      }));
      const whatsappRows = parsedOrders.map((row, index) => ({
        message_id: pendingOrders[index]?.whatsAppMessageId,
        ...orderRows[index]
      }));
      if (whatsappRows.every((row) => row.message_id)) {
        await apiRequest("/whatsapp/messages/import", {
          method: "POST",
          body: JSON.stringify({ messages: whatsappRows })
        });
        setWhatsAppPendingCount((count) => Math.max(0, count - whatsappRows.length));
      } else {
        await apiRequest("/orders/bulk", {
          method: "POST",
          body: JSON.stringify({ orders: orderRows })
        });
      }
      setIsReviewOpen(false);
      setChatText("");
      setPendingOrders([]);
      setReviewRows([]);
      setDialogError("");
      setOrderPage(0);
      setDataVersion((version) => version + 1);
      notify(`${parsedOrders.length} ${parsedOrders.length === 1 ? "order" : "orders"} added to your book.`);
      ordersSectionRef.current?.scrollIntoView({ behavior: "smooth" });
    } catch (error) {
      setReviewError(error.message || "We couldn't save these orders. Please try again.");
    } finally {
      setIsSavingOrders(false);
    }
  }

  async function togglePayment(orderId) {
    const order = orders.find((item) => item.id === orderId);
    if (!order || busyOrderId) return;
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/orders/${orderId}`, {
        method: "PATCH",
        body: JSON.stringify({ paid: !order.paid })
      });
      setDataVersion((version) => version + 1);
      notify(`${order.name} marked ${order.paid ? "unpaid" : "paid"}.`);
    } catch (error) {
      notify(error.message || "We couldn't update that payment.");
    } finally {
      setBusyOrderId("");
    }
  }

  async function exportOrders() {
    try {
      const blob = await apiBlob("/orders.csv");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "hisab-orders.csv";
      link.click();
      URL.revokeObjectURL(url);
      notify("Your order book is ready to download.");
    } catch (error) {
      notify(error.message || "We couldn't export the order book.");
    }
  }

  function loadExample() {
    setChatText([
      "8/12/26, 9:14 AM - Zara Ahmed: 2 kg tamatar le ana, Rs 300",
      "8/12/26, 9:18 AM - Hamza Ali: doodh 1 litre aur bread, 250 rupees",
      "8/12/26, 9:21 AM - Maham Noor: aloo 2 kilo chahiye, 420 rupees",
      "8/12/26, 9:25 AM - Bilal Sheikh: anday 1 dozen aur butter 540 rs, paid"
    ].join("\n"));
    setDialogError("");
  }

  function clearFilters() {
    setQuery("");
    setStatusFilter("all");
    setOrderPage(0);
  }

  async function signOut() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      setUser(null);
      setOrders([]);
      setOrdersTotal(0);
      setSummary(emptySummary);
      setUnpaidPeople([]);
    } catch (error) {
      notify(error.message || "We couldn't sign you out.");
    }
  }

  if (authLoading) {
    return <main className="auth-page"><p className="auth-loading">Opening your order book…</p></main>;
  }
  if (!user) return <AuthGate onAuthenticated={acceptAuthenticatedUser} initialError={authError} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="Hisab home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32"><path d="M8 7.5h11.5a4.5 4.5 0 0 1 4.5 4.5v13l-4-2.4-4 2.4-4-2.4-4 2.4v-17.5Z"/><path d="M12 13h8M12 17h8"/></svg>
          </span>
          <span className="brand-name">hisab<span>.</span></span>
        </a>

        <div className="workspace-label">WORKSPACE</div>
        <button className="group-switcher" type="button" aria-label="Current group">
          <span className="group-avatar">{initials(workspaceName)}</span>
          <span className="switcher-copy"><strong>{workspaceName}</strong><small>Order workspace</small></span>
          <Icon className="chevron"><path d="m4 6 4 4 4-4"/></Icon>
        </button>

        <div className="nav-label">MENU</div>
        <nav className="main-nav" aria-label="Main navigation">
          <a className="nav-link active" href="#overview" aria-current="page">
            <Icon><rect x="3" y="3" width="5.5" height="5.5" rx="1.2"/><rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2"/><rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2"/><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2"/></Icon>
            Overview
          </a>
          <a className="nav-link" href="#orders" onClick={() => { setStatusFilter("all"); setOrderPage(0); }}>
            <Icon><path d="M5 4.5h10M5 8.5h10M5 12.5h6"/><path d="M3.5 2.5h13v15h-13z"/></Icon>
            All orders <span className="nav-count">{String(summary.order_count).padStart(2, "0")}</span>
          </a>
          <a className="nav-link" href="#orders" onClick={showUnpaid}>
            <Icon><circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 1.5"/></Icon>
            Payments
          </a>
          <button className="nav-link nav-link-button" type="button" onClick={() => setIsWhatsAppOpen(true)}>
            <Icon><path d="M16.5 14.5a7 7 0 0 1-10.2 1.7L3 17l.8-3.1A7 7 0 1 1 16.5 14.5Z"/><path d="M7.5 7.5c.4 2.1 2.1 3.8 4.2 4.2"/></Icon>
            WhatsApp
            {whatsAppPendingCount > 0 && (
              <span className="nav-count">{String(whatsAppPendingCount).padStart(2, "0")}</span>
            )}
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <span className="help-spark">✳</span>
            <strong>Less chat, more clarity.</strong>
            <p>Connect a business number or import a chat export.</p>
            <button type="button" className="help-link" onClick={openImport}>Import a chat <span>↗</span></button>
          </div>
          <div className="profile">
            <div className="profile-avatar">AK</div>
            <div className="profile-copy"><strong>{user.display_name}</strong><small>{user.email}</small></div>
            <button className="profile-menu" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}>↗</button>
          </div>
        </div>
      </aside>

      <main className="main-content" id="overview">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>{workspaceName}</strong></div>
          <div className="topbar-actions">
            <span className="sync-state"><span className="sync-dot"></span> {syncStatus}</span>
            <button className="icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}>
              <Icon><path d="M8 3H4v14h4M11 7l4 3-4 3M7 10h8"/></Icon>
            </button>
            <button className="button button-primary button-small" type="button" onClick={openImport}>
              <Icon><path d="M10 13V3m-4 4 4-4 4 4M4 12v4h12v-4"/></Icon>
              Import chat
            </button>
          </div>
        </header>

        <div className="page-wrap">
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><span className="eyebrow-icon">✳</span> YOUR GROUP ORDER BOOK</div>
              <h1>Good morning, {firstName} <span className="wave">✦</span></h1>
              <p className="welcome-copy">The market run, without the message hunt.</p>
            </div>
            <button className="date-pill" type="button" aria-label="Current date">
              <Icon><rect x="3" y="5" width="14" height="12" rx="2"/><path d="M6.5 3v4M13.5 3v4M3 9h14"/></Icon>
              {currentDate}
              <Icon className="date-chevron"><path d="m4 6 4 4 4-4"/></Icon>
            </button>
          </section>

          <section className="stats-grid" aria-label="Order summary">
            <article className="stat-card stat-card-primary">
              <div className="stat-top"><span className="stat-label">Total orders</span><span className="stat-icon mint-icon"><Icon><path d="M5 4.5h10M5 8.5h10M5 12.5h6"/><path d="M3.5 2.5h13v15h-13z"/></Icon></span></div>
              <div className="stat-value">{String(summary.order_count).padStart(2, "0")}</div>
              <div className="stat-note"><span className="trend-icon">↗</span> <strong>Saved</strong> in your workspace</div>
              <div className="stat-decoration decoration-one"></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span className="stat-label">Collected</span><span className="stat-icon peach-icon"><Icon><path d="M3 7h14v9H3zM3 9h14M6 4h8"/><path d="M13 12h1"/></Icon></span></div>
              <div className="stat-value"><small>Rs</small> {paidTotal.toLocaleString("en-PK")}</div>
              <div className="stat-note"><span className="soft-dot green-dot"></span> <strong>{summary.paid_count} {summary.paid_count === 1 ? "order" : "orders"}</strong> paid</div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span className="stat-label">Still to collect</span><span className="stat-icon lilac-icon"><Icon><circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 1.5"/></Icon></span></div>
              <div className="stat-value"><small>Rs</small> {outstanding.toLocaleString("en-PK")}</div>
              <div className="stat-note"><span className="soft-dot orange-dot"></span> <strong>{summary.unpaid_count} {summary.unpaid_count === 1 ? "order" : "orders"}</strong> unpaid</div>
            </article>
          </section>

          <section className="attention-card" aria-labelledby="attention-title">
            <div className="attention-icon" aria-hidden="true">
              <Icon><path d="M12 3.5 21 20H3l9-16.5Z"/><path d="M12 9v5M12 17.2v.1"/></Icon>
            </div>
            <div className="attention-copy">
              <div className="attention-heading"><h2 id="attention-title">A little nudge, maybe?</h2><span className="attention-badge">{summary.unpaid_count} unpaid</span></div>
              <p>{summary.unpaid_count
                ? <>There’s <strong>{money(outstanding)}</strong> waiting in the group. These folks haven’t paid yet.</>
                : "Everyone’s settled up. Nice work keeping the group in sync."}</p>
            </div>
            <div className="unpaid-people" aria-label="People with outstanding payments">
              {unpaidPeople.map((order, index) => (
                <div className="unpaid-person" key={order.id}>
                  <span className={`mini-avatar color-${index % 3}`}>{initials(order.name)}</span>
                  <span>{order.name.split(" ")[0]}</span>
                </div>
              ))}
            </div>
            <button className="text-button" type="button" onClick={showUnpaid}>See all <span>→</span></button>
          </section>

          <section className="orders-section" id="orders" ref={ordersSectionRef}>
            <div className="section-heading">
              <div>
                <div className="eyebrow table-eyebrow">THE RUNNING LIST</div>
                <h2>Orders <span className="order-total">{String(ordersTotal).padStart(2, "0")}</span></h2>
              </div>
              <div className="table-actions">
                <label className="search-box">
                  <Icon><circle cx="8.8" cy="8.8" r="5.8"/><path d="m13 13 4 4"/></Icon>
                  <input id="order-search" type="search" value={query} onChange={(event) => { setQuery(event.target.value); setOrderPage(0); }} placeholder="Search people or items" aria-label="Search orders" />
                  <kbd>⌘ K</kbd>
                </label>
                <label className="filter-wrap">
                  <Icon><path d="M3 5h14M5.5 10h9M8 15h4"/></Icon>
                  <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setOrderPage(0); }} aria-label="Filter by payment status">
                    <option value="all">All orders</option>
                    <option value="unpaid">Unpaid only</option>
                    <option value="paid">Paid only</option>
                  </select>
                </label>
                <button className="button button-outline export-button" type="button" onClick={exportOrders}>
                  <Icon><path d="M10 3v10m-4-4 4 4 4-4M4 15v2h12v-2"/></Icon>
                  Export
                </button>
              </div>
            </div>

            <div className="table-card">
              <div className="table-scroll">
                <table>
                  <thead><tr><th>PERSON</th><th>ORDER DETAILS</th><th>AMOUNT</th><th>PAYMENT</th><th>ADDED</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {visibleOrders.map((order) => {
                      const originalIndex = orders.indexOf(order);
                      return (
                        <tr key={order.id}>
                          <td><div className="person-cell"><span className={`person-avatar ${avatarColors[originalIndex % avatarColors.length]}`}>{initials(order.name)}</span><span className="person-info"><strong>{order.name}</strong><small>Group member</small></span></div></td>
                          <td><span className="order-item" title={order.item}>{order.item}</span></td>
                          <td className="amount-cell">{money(order.amount)}</td>
                          <td><span className={`status-pill ${order.paid ? "status-paid" : "status-unpaid"}`}>{order.paid ? "Paid" : "Unpaid"}</span></td>
                          <td className="added-date">{order.added}</td>
                          <td><button className="row-action" type="button" disabled={busyOrderId === order.id} onClick={() => togglePayment(order.id)} aria-label={`Mark ${order.name} ${order.paid ? "unpaid" : "paid"}`} title={order.paid ? "Mark unpaid" : "Mark paid"}>···</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {visibleOrders.length === 0 && (
                <div className="empty-state">
                  <div className="empty-state-icon">⌕</div>
                  <strong>No orders found</strong>
                  <p>Try a different search or payment filter.</p>
                  <button className="text-button" type="button" onClick={clearFilters}>Clear filters <span>→</span></button>
                </div>
              )}
              {visibleOrders.length > 0 && (
                <footer className="table-footer">
                  <span>Showing {firstVisibleOrder}–{lastVisibleOrder} of {ordersTotal} orders</span>
                  <div className="pagination">
                    <button type="button" disabled={orderPage === 0} onClick={() => setOrderPage((page) => Math.max(0, page - 1))} aria-label="Previous page">←</button>
                    <span className="page-current" aria-current="page">{orderPage + 1} / {orderPageCount}</span>
                    <button type="button" disabled={orderPage + 1 >= orderPageCount} onClick={() => setOrderPage((page) => Math.min(orderPageCount - 1, page + 1))} aria-label="Next page">→</button>
                  </div>
                </footer>
              )}
            </div>
            <p className="privacy-note"><Icon><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></Icon> Export files stay in this browser; business inbox messages stay until imported or dismissed.</p>
          </section>

          <footer className="page-footer"><span>Made for the group that always remembers one more thing.</span><span>Need a hand? <a href="mailto:hello@hisab.app">Say salam ↗</a></span></footer>
        </div>
      </main>

      <dialog className="import-dialog" ref={importDialogRef} aria-labelledby="import-title" onCancel={(event) => { event.preventDefault(); setIsImportOpen(false); }}>
        <form method="dialog" className="dialog-close-form"><button className="dialog-close" aria-label="Close import dialog" onClick={() => setIsImportOpen(false)}>×</button></form>
        <div className="dialog-icon"><Icon><path d="M12 16V4m-5 5 5-5 5 5M5 14v5h14v-5"/></Icon></div>
        <div className="eyebrow">FROM CHAT TO CHART</div>
        <h2 id="import-title">Bring the chat in.</h2>
        <p className="dialog-description">Paste a WhatsApp export or choose a .txt file. We’ll find the orders and amounts for you to review.</p>
        <label className="file-drop" htmlFor="chat-file">
          <span className="upload-mark">↑</span><span><strong>Choose a chat export</strong><small>WhatsApp .txt file · processed on this device</small></span>
          <input id="chat-file" type="file" accept=".txt,text/plain" onChange={handleFileChange} />
        </label>
        <div className="or-divider"><span>or paste messages</span></div>
        <textarea value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder={"8/12/26, 9:14 AM - Zara: 2 kg tamatar le ana, Rs 300\n8/12/26, 9:18 AM - Hamza: doodh 1 litre aur bread, 250 rupees"} />
        <div className="import-hint"><span className="hint-dot"></span> Roman Urdu works great. You can review every order before adding.</div>
        {dialogError && <div className="dialog-error" role="alert">{dialogError}</div>}
        <div className="dialog-actions">
          <button type="button" className="button button-quiet" onClick={loadExample}>Try a sample</button>
          <button type="button" className="button button-primary" onClick={handleParseChat}>Find orders <span>→</span></button>
        </div>
      </dialog>

      <dialog className="review-dialog" ref={reviewDialogRef} aria-labelledby="review-title" onCancel={(event) => { event.preventDefault(); setIsReviewOpen(false); }}>
        <form method="dialog" className="dialog-close-form"><button className="dialog-close" aria-label="Close order review" onClick={() => setIsReviewOpen(false)}>×</button></form>
        <div className="eyebrow">QUICK REVIEW</div>
        <h2 id="review-title">We found <span>{reviewRows.length}</span> orders.</h2>
        <p className="dialog-description">Check the details before they join your order book.</p>
        <div className="review-list">
          {reviewRows.map((order, index) => (
            <div className="review-row" key={order.id}>
              <input className="review-person-input" aria-label="Person name" value={order.name} maxLength={80} onChange={(event) => updateReviewRow(index, "name", event.target.value)} />
              <input className="review-item-input" aria-label="Order details" value={order.item} maxLength={120} onChange={(event) => updateReviewRow(index, "item", event.target.value)} />
              <input className="review-amount-input" aria-label="Amount in rupees" type="number" min="0" step="1" value={order.amount || ""} placeholder="Rs amount" onChange={(event) => updateReviewRow(index, "amount", event.target.value)} />
              <small>{order.paid ? "Marked paid in chat" : "Payment not mentioned"}</small>
              <small>{order.amount ? "Amount found" : "Add amount"}</small>
            </div>
          ))}
        </div>
        {reviewError && <div className="dialog-error" role="alert">{reviewError}</div>}
        <div className="dialog-actions"><button type="button" className="button button-quiet" disabled={isSavingOrders} onClick={() => { setIsReviewOpen(false); setIsImportOpen(true); }}>Back</button><button type="button" className="button button-primary" disabled={isSavingOrders} onClick={handleAddOrders}>{isSavingOrders ? "Saving…" : <>Add to order book <span>→</span></>}</button></div>
      </dialog>
      {isWhatsAppOpen && (
        <WhatsAppInbox
          onClose={() => setIsWhatsAppOpen(false)}
          onImportMessages={handleImportWhatsAppMessages}
          onPendingCount={setWhatsAppPendingCount}
        />
      )}
      <ChatAssistant />
      <div className={`toast${toastMessage ? " visible" : ""}`} role="status" aria-live="polite">{toastMessage}</div>
    </div>
  );
}

export default App;
