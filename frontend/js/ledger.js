/* Sales ledger and the customer directory derived from sales. */
(() => {
  const state = { sales: [], customers: [], tab: "sales", search: "" };
  let root = null;

  const matches = (...fields) =>
    fields.join(" ").toLowerCase().includes(state.search.trim().toLowerCase());

  const table = (headings, lines) => lines.length
    ? `<table><thead><tr>${headings.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
       <tbody>${lines.join("")}</tbody></table>`
    : `<div class="empty">No records match your search.</div>`;

  function salesTable() {
    const lines = state.sales.filter((s) => matches(s.invoice_number, s.customer_name,
      s.customer_phone, s.cashier_name, s.payment_method)).map((s) => `<tr>
        <td class="mono">${esc(s.invoice_number)}</td>
        <td>${formatDate(s.sale_date)}</td>
        <td>${esc(s.customer_name)}<div class="muted mono">${esc(s.customer_phone)}</div></td>
        <td>${esc(s.cashier_name)}</td>
        <td><span class="pill">${esc(s.payment_method)}</span></td>
        <td class="num">${money(s.tax_amount)}</td>
        <td class="num">${money(s.total_amount)}</td>
        <td><button class="btn btn-sm" data-invoice="${s.sale_id}">View Invoice</button></td>
      </tr>`);
    return table(["Invoice", "Date and time", "Customer", "Cashier", "Payment", "GST",
      "Total", ""], lines);
  }

  function customerTable() {
    const lines = state.customers
      .filter((c) => matches(c.customer_name, c.customer_phone)).map((c) => `<tr>
        <td><strong>${esc(c.customer_name)}</strong></td>
        <td class="mono">${esc(c.customer_phone)}</td>
        <td class="mono">${c.visits}</td>
        <td class="num">${money(c.total_spend)}</td>
        <td>${formatDate(c.last_visit)}</td>
        <td><button class="btn btn-sm" data-history="${esc(c.customer_phone)}">History</button></td>
      </tr>`);
    return table(["Customer", "Mobile", "Visits", "Total spend", "Last visit", ""], lines);
  }

  function draw() {
    root.querySelectorAll("[data-tab]").forEach((tab) =>
      tab.classList.toggle("active", tab.dataset.tab === state.tab));
    root.querySelector("#count").textContent =
      `${state.sales.length} invoices, ${state.customers.length} customers`;
    root.querySelector("#records").innerHTML =
      state.tab === "sales" ? salesTable() : customerTable();
  }

  async function openInvoice(saleId) {
    showInvoice(await api(`/api/sales/${saleId}`));
  }

  async function openHistory(phone) {
    const history = await api(`/api/customers/${encodeURIComponent(phone)}/history`);
    const spend = history.reduce((sum, sale) => sum + sale.total_amount, 0);
    const body = openDrawer(history[0].customer_name, `<div class="stack">
      <div class="muted mono">${esc(phone)} · ${history.length} visits · ${money(spend)}</div>
      ${history.map((sale) => `<div class="card stack">
        <div class="row between"><strong class="mono">${esc(sale.invoice_number)}</strong>
          <span class="price">${money(sale.total_amount)}</span></div>
        <div class="muted">${formatDate(sale.sale_date)}, billed by ${esc(sale.cashier_name)}</div>
        <div>${sale.items.map((i) =>
          `<div>${i.quantity_sold} × ${esc(i.product_name)}</div>`).join("")}</div>
        <button class="btn btn-sm" data-invoice="${sale.sale_id}">View Invoice</button>
      </div>`).join("")}</div>`);
    body.querySelectorAll("[data-invoice]").forEach((button) =>
      button.addEventListener("click", () =>
        openInvoice(button.dataset.invoice).catch(() => {})));
  }

  function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    const { tab, invoice, history } = button.dataset;
    if (tab) {
      state.tab = tab;
      draw();
    } else if (invoice) {
      openInvoice(invoice).catch(() => {});
    } else if (history) {
      openHistory(history).catch(() => {});
    }
  }

  Views.ledger = {
    title: "Sales & Customers",
    subtitle: "Every invoice and returning customer",
    async render(element) {
      root = element;
      root.innerHTML = `
        <div class="row between toolbar">
          <div class="tabs">
            <button class="tab" data-tab="sales">Sales Ledger</button>
            <button class="tab" data-tab="customers">Previous Customers Directory</button>
          </div>
          <input class="input" id="ledger-search" type="search" aria-label="Search records"
            placeholder="Search name, mobile or invoice" value="${esc(state.search)}">
        </div>
        <div class="muted" id="count"></div>
        <div class="card table-wrap" id="records"><div class="empty">Loading records</div></div>`;
      [state.sales, state.customers] = await Promise.all(
        [api("/api/sales"), api("/api/customers")]);
      root.addEventListener("click", onClick);
      root.querySelector("#ledger-search").addEventListener("input", (event) => {
        state.search = event.target.value;
        draw();
      });
      draw();
    }
  };
})();
