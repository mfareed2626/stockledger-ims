/* POS billing. showInvoice() is shared with the Sales Ledger. */
function showInvoice(sale) {
  const cgst = Math.round(sale.tax_amount * 50) / 100;
  const body = openDrawer(sale.invoice_number, `
    <div class="receipt stack">
      <div><h2>StockLedger · HKBK STORE</h2><div>Tax Invoice</div></div>
      <div class="row between">
        <div><strong class="mono">${esc(sale.invoice_number)}</strong><br>${formatDate(sale.sale_date)}<br>
          Cashier: ${esc(sale.cashier_name)}</div>
        <div>${esc(sale.customer_name)}<br><span class="mono">${esc(sale.customer_phone)}</span><br>
          Paid by ${esc(sale.payment_method)}</div>
      </div>
      <table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th>
        <th class="num">Amount</th></tr></thead><tbody>
        ${sale.items.map((i) => `<tr><td>${esc(i.product_name)}<div class="sku mono">${esc(i.sku)}</div></td>
          <td class="num">${i.quantity_sold}</td><td class="num">${money(i.unit_price)}</td>
          <td class="num">${money(i.subtotal)}</td></tr>`).join("")}
      </tbody></table>
      <div class="totals mono">
        <div><span>Subtotal</span><span>${money(sale.subtotal)}</span></div>
        <div><span>CGST 9%</span><span>${money(cgst)}</span></div>
        <div><span>SGST 9%</span><span>${money(sale.tax_amount - cgst)}</span></div>
        <div class="grand"><span>Grand Total</span><span>${money(sale.total_amount)}</span></div>
      </div>
      <button class="btn btn-primary no-print">Print Invoice</button>
    </div>`);
  body.querySelector("button").addEventListener("click", () => window.print());
}

(() => {
  const blank = () => ({ name: "", phone: "", payment: "UPI" });
  const state = { products: [], customers: [], cart: new Map(), search: "",
    category: "", customer: blank(), busy: false };
  let root = null;
  const $ = (selector) => root.querySelector(selector);
  const find = (id) => state.products.find((p) => p.product_id === Number(id));

  function drawProducts() {
    const term = state.search.toLowerCase();
    const list = state.products.filter((p) =>
      (p.sku + " " + p.product_name).toLowerCase().includes(term) &&
      (!state.category || p.category === state.category));
    $("#pos-grid").innerHTML = list.length ? list.map((p) => {
      const status = stockState(p);
      return `<button class="card product" data-add="${p.product_id}" ${p.stock_quantity ? "" : "disabled"}>
        <span class="row between">${categoryTile(p.category)}<span class="sku mono">${esc(p.sku)}</span></span>
        <span class="name">${esc(p.product_name)}</span>
        <span class="row between"><span class="price">${money(p.unit_price)}</span>
          <span class="status ${status.key}">${status.label}</span></span>
      </button>`;
    }).join("") : `<div class="card empty">No products match your search.</div>`;
  }

  function drawCart() {
    let subtotal = 0;
    let units = 0;
    const lines = [...state.cart].map(([id, quantity]) => {
      const product = find(id);
      const amount = product.unit_price * quantity;
      subtotal += amount;
      units += quantity;
      return `<div class="cart-line">
        <div><strong>${esc(product.product_name)}</strong>
          <div class="muted mono">${money(product.unit_price)} each</div></div>
        <div class="num">${money(amount)}</div>
        <span class="stepper">
          <button data-step="-1" data-id="${id}" aria-label="Decrease quantity">−</button>
          <span>${quantity}</span>
          <button data-step="1" data-id="${id}" aria-label="Increase quantity"
            ${quantity >= product.stock_quantity ? "disabled" : ""}>+</button>
        </span>
        <button class="btn btn-sm btn-danger" data-remove="${id}">Remove</button>
      </div>`;
    });
    subtotal = Math.round(subtotal * 100) / 100;
    const tax = Math.round(subtotal * 18) / 100;
    const cgst = Math.round(tax * 50) / 100;
    $("#cart-count").textContent = `${units} ${units === 1 ? "unit" : "units"}`;
    $("#cart-lines").innerHTML = lines.join("") || `<div class="empty">Select a product to start a bill.</div>`;
    $("#totals").innerHTML = `
      <div><span>Subtotal</span><span>${money(subtotal)}</span></div>
      <div><span>CGST 9%</span><span>${money(cgst)}</span></div>
      <div><span>SGST 9%</span><span>${money(tax - cgst)}</span></div>
      <div class="grand"><span>Grand Total</span><span>${money(subtotal + tax)}</span></div>`;
    $("#checkout").disabled = !state.cart.size || state.busy;
  }

  async function load() {
    [state.products, state.customers] = await Promise.all(
      [api("/api/products"), api("/api/customers")]);
    // Keep the cart within live stock.
    for (const [id, quantity] of state.cart) {
      const stock = find(id)?.stock_quantity || 0;
      if (stock) state.cart.set(id, Math.min(quantity, stock));
      else state.cart.delete(id);
    }
    $("#customers").innerHTML = state.customers.map((c) =>
      `<option value="${esc(c.customer_name)} · ${esc(c.customer_phone)}"></option>`).join("");
    drawProducts();
    drawCart();
  }

  function fillCustomer() {
    $("#name").value = state.customer.name;
    $("#phone").value = state.customer.phone;
    $("#payment").value = state.customer.payment;
  }

  async function checkout() {
    const { name, phone, payment } = state.customer;
    if (name.trim().length < 2) return toast("Enter the customer’s name.", "error");
    if (!/^[6-9]\d{9}$/.test(phone)) return toast("Enter a 10-digit mobile number starting 6–9.", "error");
    state.busy = true;
    drawCart();
    try {
      const sale = await api("/api/sales/checkout", { method: "POST", body: {
        customer_name: name.trim(), customer_phone: phone, payment_method: payment,
        items: [...state.cart].map(([product_id, quantity]) => ({ product_id, quantity }))
      } });
      state.cart.clear();
      state.customer = blank();
      fillCustomer();
      $("#lookup").value = "";
      toast(`Sale saved as ${sale.invoice_number}.`);
      showInvoice(sale);
    } finally {
      state.busy = false;
      await load(); // also refreshes stock after a rejected sale
    }
  }

  function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    const { add, step, id, remove, category } = button.dataset;
    if (category !== undefined) {
      state.category = category;
      root.querySelectorAll("[data-category]").forEach((chip) =>
        chip.classList.toggle("active", chip === button));
      drawProducts();
    } else if (state.busy) {
      return;
    } else if (add) {
      const product = find(add);
      const quantity = state.cart.get(product.product_id) || 0;
      if (quantity >= product.stock_quantity) return toast("No more units in stock.", "error");
      state.cart.set(product.product_id, quantity + 1);
      drawCart();
    } else if (step) {
      const next = state.cart.get(Number(id)) + Number(step);
      if (next < 1) state.cart.delete(Number(id));
      else state.cart.set(Number(id), Math.min(next, find(id).stock_quantity));
      drawCart();
    } else if (remove) {
      state.cart.delete(Number(remove));
      drawCart();
    } else if (button.id === "walk-in") {
      state.customer = blank();
      fillCustomer();
      $("#lookup").value = "";
    } else if (button.id === "checkout") {
      checkout().catch(() => {});
    }
  }

  function onInput(event) {
    const { id, value } = event.target;
    if (id === "pos-search") {
      state.search = value;
      drawProducts();
    } else if (id === "lookup") {
      const match = state.customers.find((c) => `${c.customer_name} · ${c.customer_phone}` === value);
      if (match) {
        Object.assign(state.customer, { name: match.customer_name, phone: match.customer_phone });
        fillCustomer();
      }
    } else if (["name", "phone", "payment"].includes(id)) {
      state.customer[id] = value;
    }
  }

  Views.pos = {
    title: "POS Billing",
    subtitle: "Build a bill and complete the sale",
    async render(element) {
      root = element;
      root.innerHTML = `<div class="pos">
        <section class="stack">
          <input class="input" id="pos-search" type="search" placeholder="Search SKU or product name"
            aria-label="Search products" value="${esc(state.search)}">
          <div class="chips">${["", ...CATEGORIES].map((c) => `
            <button class="chip ${c === state.category ? "active" : ""}" data-category="${c}">
              ${c || "All Categories"}</button>`).join("")}</div>
          <div class="grid-3" id="pos-grid"></div>
        </section>
        <aside class="card cart stack">
          <div class="row between"><h2>Active bill</h2><span class="pill pill-accent" id="cart-count"></span></div>
          <label class="field">Previous customer
            <input class="input" id="lookup" list="customers" placeholder="Search name or mobile">
            <datalist id="customers"></datalist></label>
          <button class="btn btn-sm" id="walk-in">New Walk-in</button>
          <label class="field">Customer name<input class="input" id="name" maxlength="80"></label>
          <label class="field">10-digit mobile
            <input class="input mono" id="phone" inputmode="numeric" maxlength="10"></label>
          <label class="field">Payment method<select class="input" id="payment">
            <option value="UPI">UPI (PhonePe / GPay / BHIM)</option>
            <option value="Cash">Cash</option><option value="Card">Card</option></select></label>
          <div id="cart-lines"></div>
          <div class="totals mono" id="totals"></div>
          <button class="btn btn-primary btn-block" id="checkout">Complete Sale &amp; Generate Invoice</button>
        </aside>
      </div>`;
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      fillCustomer();
      await load();
    }
  };
})();
