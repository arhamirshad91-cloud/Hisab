(function () {
  "use strict";

  const seedOrders = [
    { id: "o-1", name: "Zara Ahmed", phone: "Group member", item: "2 kg tamatar, 1 kg piyaz", amount: 300, paid: true, added: "9:14 AM" },
    { id: "o-2", name: "Hamza Ali", phone: "Group member", item: "Doodh 1 litre, bread", amount: 250, paid: true, added: "9:18 AM" },
    { id: "o-3", name: "Maham Noor", phone: "Group member", item: "Aloo 2 kg, dhania", amount: 420, paid: false, added: "9:21 AM" },
    { id: "o-4", name: "Bilal Sheikh", phone: "Group member", item: "Anday 1 dozen, butter", amount: 540, paid: true, added: "9:25 AM" },
    { id: "o-5", name: "Sana Tariq", phone: "Group member", item: "Kela 1 dozen", amount: 280, paid: false, added: "9:31 AM" },
    { id: "o-6", name: "Usman Raza", phone: "Group member", item: "Chicken 1 kg, lemon", amount: 760, paid: true, added: "9:36 AM" },
    { id: "o-7", name: "Ayesha Khan", phone: "Group member", item: "Dahi 1 kg, podina", amount: 310, paid: false, added: "9:42 AM" },
    { id: "o-8", name: "Daniyal Shah", phone: "Group member", item: "Kheera, salad patta", amount: 290, paid: true, added: "9:48 AM" }
  ];
  const colors = ["", "avatar-1", "avatar-2", "avatar-3", "avatar-4"];
  const orderBody = document.getElementById("orders-body");
  const searchInput = document.getElementById("order-search");
  const statusFilter = document.getElementById("status-filter");
  const importDialog = document.getElementById("import-dialog");
  const reviewDialog = document.getElementById("review-dialog");
  const chatText = document.getElementById("chat-text");
  const toast = document.getElementById("toast");
  let orders = loadOrders();
  let pendingOrders = [];
  let toastTimer;
  document.getElementById("current-date").textContent = new Intl.DateTimeFormat("en-PK", {
    weekday: "long", day: "numeric", month: "long"
  }).format(new Date());

  function loadOrders() {
    try {
      const saved = localStorage.getItem("hisab-orders-v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.every(isValidOrder)) return parsed;
      }
    } catch (error) {
      console.warn("Could not load saved order book.", error);
    }
    return seedOrders.map((order) => ({ ...order }));
  }

  function isValidOrder(order) {
    return order && typeof order.id === "string" && typeof order.name === "string" &&
      typeof order.item === "string" && Number.isFinite(order.amount) &&
      typeof order.paid === "boolean" && typeof order.added === "string";
  }

  function saveOrders() {
    try {
      localStorage.setItem("hisab-orders-v1", JSON.stringify(orders));
      document.querySelector(".sync-state").innerHTML = '<span class="sync-dot"></span> All changes saved';
    } catch (error) {
      document.querySelector(".sync-state").innerHTML = '<span class="sync-dot" style="background:#d17b54"></span> Could not save locally';
      console.error("Could not save order book to this browser.", error);
    }
  }

  function initials(name) {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
  }

  function money(amount) {
    return "Rs " + Number(amount).toLocaleString("en-PK");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function render() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    const status = statusFilter.value;
    const visible = orders.filter((order) => {
      const matchesStatus = status === "all" || (status === "paid" ? order.paid : !order.paid);
      const matchesQuery = !query || (order.name + " " + order.item).toLocaleLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });

    orderBody.innerHTML = visible.map((order) => {
      const originalIndex = orders.indexOf(order);
      const statusText = order.paid ? "Paid" : "Unpaid";
      return `<tr>
        <td><div class="person-cell"><span class="person-avatar ${colors[originalIndex % colors.length]}">${escapeHtml(initials(order.name))}</span><span class="person-info"><strong>${escapeHtml(order.name)}</strong><small>${escapeHtml(order.phone || "Group member")}</small></span></div></td>
        <td><span class="order-item" title="${escapeHtml(order.item)}">${escapeHtml(order.item)}</span></td>
        <td class="amount-cell">${money(order.amount)}</td>
        <td><span class="status-pill ${order.paid ? "status-paid" : "status-unpaid"}">${statusText}</span></td>
        <td class="added-date">${escapeHtml(order.added)}</td>
        <td><button class="row-action" type="button" data-toggle-payment="${escapeHtml(order.id)}" aria-label="${order.paid ? "Mark " + escapeHtml(order.name) + " unpaid" : "Mark " + escapeHtml(order.name) + " paid"}" title="${order.paid ? "Mark unpaid" : "Mark paid"}">···</button></td>
      </tr>`;
    }).join("");

    document.getElementById("empty-state").hidden = visible.length > 0;
    document.querySelector(".table-footer").hidden = visible.length === 0;
    document.getElementById("table-range").textContent = `Showing ${visible.length} of ${orders.length} orders`;
    document.getElementById("stat-orders").textContent = String(orders.length).padStart(2, "0");
    document.getElementById("orders-heading-count").textContent = String(orders.length).padStart(2, "0");
    document.getElementById("nav-order-count").textContent = String(orders.length).padStart(2, "0");

    const paidOrders = orders.filter((order) => order.paid);
    const unpaidOrders = orders.filter((order) => !order.paid);
    const paidTotal = paidOrders.reduce((sum, order) => sum + order.amount, 0);
    const outstanding = unpaidOrders.reduce((sum, order) => sum + order.amount, 0);
    document.getElementById("stat-collected").innerHTML = `<small>Rs</small> ${paidTotal.toLocaleString("en-PK")}`;
    document.getElementById("stat-outstanding").innerHTML = `<small>Rs</small> ${outstanding.toLocaleString("en-PK")}`;
    document.getElementById("paid-count").textContent = `${paidOrders.length} ${paidOrders.length === 1 ? "person" : "people"}`;
    document.getElementById("unpaid-count").textContent = `${unpaidOrders.length} ${unpaidOrders.length === 1 ? "person" : "people"}`;
    document.getElementById("unpaid-badge").textContent = `${unpaidOrders.length} unpaid`;
    document.getElementById("unpaid-summary").innerHTML = unpaidOrders.length
      ? `There’s <strong>${money(outstanding)}</strong> waiting in the group. These folks haven’t paid yet.`
      : "Everyone’s settled up. Nice work keeping the group in sync.";
    document.getElementById("unpaid-people").innerHTML = unpaidOrders.slice(0, 3).map((order, index) =>
      `<div class="unpaid-person"><span class="mini-avatar color-${index % 3}">${escapeHtml(initials(order.name))}</span><span>${escapeHtml(order.name.split(" ")[0])}</span></div>`
    ).join("");
    saveOrders();
  }

  function notify(message) {
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 2800);
  }

  function openImport() {
    document.getElementById("dialog-error").hidden = true;
    importDialog.showModal();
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
        activeMessage += " " + rawLine.trim();
      } else if (!messageStart.test(rawLine) && rawLine.trim()) {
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

  function showReview(found) {
    pendingOrders = found;
    document.getElementById("review-count").textContent = String(found.length);
    document.getElementById("review-error").hidden = true;
    document.getElementById("review-list").innerHTML = found.map((order, index) =>
      `<div class="review-row" data-review-index="${index}">
        <input class="review-person-input" aria-label="Person name" value="${escapeHtml(order.name)}" maxlength="80" />
        <input class="review-item-input" aria-label="Order details" value="${escapeHtml(order.item)}" maxlength="120" />
        <input class="review-amount-input" aria-label="Amount in rupees" type="number" min="0" step="1" value="${order.amount || ""}" placeholder="Rs amount" />
        <small>${order.paid ? "Marked paid in chat" : "Payment not mentioned"}</small>
        <small>${order.amount ? "Amount found" : "Add amount"}</small>
      </div>`
    ).join("");
    importDialog.close();
    reviewDialog.showModal();
  }

  document.querySelectorAll("[data-open-import]").forEach((button) => button.addEventListener("click", openImport));
  document.querySelectorAll("[data-show-unpaid], [data-nav-filter='unpaid']").forEach((button) => button.addEventListener("click", () => {
    statusFilter.value = "unpaid";
    render();
    document.getElementById("orders").scrollIntoView({ behavior: "smooth" });
  }));
  document.querySelector("[data-nav-filter='all']").addEventListener("click", () => {
    statusFilter.value = "all";
    render();
  });
  orderBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-toggle-payment]");
    if (!button) return;
    const order = orders.find((item) => item.id === button.dataset.togglePayment);
    if (!order) return;
    order.paid = !order.paid;
    render();
    notify(`${order.name} marked ${order.paid ? "paid" : "unpaid"}.`);
  });
  searchInput.addEventListener("input", render);
  statusFilter.addEventListener("change", render);
  document.getElementById("clear-filters").addEventListener("click", () => {
    searchInput.value = "";
    statusFilter.value = "all";
    render();
  });
  document.getElementById("export-button").addEventListener("click", () => {
    const rows = [["Person", "Order", "Amount (PKR)", "Payment", "Added"], ...orders.map((order) =>
      [order.name, order.item, order.amount, order.paid ? "Paid" : "Unpaid", order.added]
    )];
    const csv = rows.map((row) => row.map((field) => `"${String(field).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    link.download = "hisab-orders.csv";
    link.click();
    URL.revokeObjectURL(link.href);
    notify("Your order book is ready to download.");
  });
  document.getElementById("load-example").addEventListener("click", () => {
    chatText.value = [
      "8/12/26, 9:14 AM - Zara Ahmed: 2 kg tamatar le ana, Rs 300",
      "8/12/26, 9:18 AM - Hamza Ali: doodh 1 litre aur bread, 250 rupees",
      "8/12/26, 9:21 AM - Maham Noor: aloo 2 kilo chahiye, 420 rupees",
      "8/12/26, 9:25 AM - Bilal Sheikh: anday 1 dozen aur butter 540 rs, paid"
    ].join("\n");
    document.getElementById("dialog-error").hidden = true;
  });
  document.getElementById("chat-file").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      document.getElementById("dialog-error").textContent = "That file is over 2 MB. Please choose a smaller chat export.";
      document.getElementById("dialog-error").hidden = false;
      event.target.value = "";
      return;
    }
    try {
      chatText.value = await file.text();
      document.getElementById("dialog-error").hidden = true;
    } catch (error) {
      document.getElementById("dialog-error").textContent = "We couldn’t read that file. Please paste the chat text instead.";
      document.getElementById("dialog-error").hidden = false;
      console.error("Could not read the selected WhatsApp export.", error);
    }
  });
  document.getElementById("parse-chat").addEventListener("click", () => {
    const errorEl = document.getElementById("dialog-error");
    const found = parseChat(chatText.value);
    if (!found.length) {
      errorEl.textContent = "We couldn’t spot any orders. Try including a person name and item, for example: “Zara: 2 kg tamatar, Rs 300”.";
      errorEl.hidden = false;
      return;
    }
    showReview(found);
  });
  document.getElementById("back-to-import").addEventListener("click", () => {
    reviewDialog.close();
    importDialog.showModal();
  });
  document.getElementById("add-orders").addEventListener("click", () => {
    const rows = Array.from(document.querySelectorAll(".review-row"));
    const parsedOrders = rows.map((row, index) => {
      const person = row.querySelector(".review-person-input").value.trim();
      const item = row.querySelector(".review-item-input").value.trim();
      const amountInput = row.querySelector(".review-amount-input").value;
      return { person, item, amount: amountInput === "" ? 0 : Number(amountInput), index };
    });
    const invalid = parsedOrders.some((order) => !order.person || !order.item || !Number.isFinite(order.amount) || order.amount < 0);
    if (invalid) {
      const errorEl = document.getElementById("review-error");
      errorEl.textContent = "Each order needs a person, item, and valid non-negative amount (use 0 if unknown).";
      errorEl.hidden = false;
      return;
    }
    orders = orders.concat(parsedOrders.map((row) => ({
      ...pendingOrders[row.index],
      name: row.person,
      item: row.item,
      amount: row.amount
    })));
    render();
    reviewDialog.close();
    chatText.value = "";
    document.getElementById("chat-file").value = "";
    notify(`${parsedOrders.length} ${parsedOrders.length === 1 ? "order" : "orders"} added to your book.`);
    document.getElementById("orders").scrollIntoView({ behavior: "smooth" });
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
      event.preventDefault();
      searchInput.focus();
    }
  });

  render();
})();
