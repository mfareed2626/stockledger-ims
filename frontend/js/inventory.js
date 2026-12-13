/* Inventory catalog: card/table views, filters, restock and CRUD drawer. */
(() => {
  const state = { products: [], search: "", category: "", status: "all", view: "grid" };
  let root = null;
  const find = (id) => state.products.find((p) => p.product_id === Number(id));

  function filtered() {
    const term = state.search.toLowerCase();
    return state.products.filter((p) =>
      (p.sku + " " + p.product_name).toLowerCase().includes(term) &&
      (!state.category || p.category === state.category) &&
      (state.status === "all" || stockState(p).key === state.status));
  }

  const level = (p) => {
    const width = Math.min(100, p.stock_quantity / Math.max(p.low_stock_threshold * 3, 1) * 100);
    return `<div class="bar ${stockState(p).key}"><span style="width:${width}%"></span></div>`;
  };

  const actions = (p) => !canManage() ? "" : `<div class="row">
    <span class="stepper">
      <button data-action="less" aria-label="Decrease restock units">−</button>
      <input type="number" min="1" max="10000" value="10" aria-label="Restock units">
      <button data-action="more" aria-label="Increase restock units">+</button>
    </span>
    <button class="btn btn-sm btn-primary" data-action="restock" data-id="${p.product_id}">+ Restock</button>
    <button class="btn btn-sm" data-action="edit" data-id="${p.product_id}">Edit</button>
    <button class="btn btn-sm btn-danger" data-action="delete" data-id="${p.product_id}">Delete</button>
  </div>`;

  const badge = (p) => {
    const status = stockState(p);
    return `<span class="status ${status.key}">${status.label}</span>`;
  };

  function draw() {
    const list = filtered();
    const target = root.querySelector("#catalog");
    if (!list.length) {
      target.innerHTML = `<div class="card empty">No products match these filters.</div>`;
    } else if (state.view === "grid") {
      target.innerHTML = `<div class="grid-3">${list.map((p) => `
        <article class="card product">
          <div class="row between">${categoryTile(p.category)}<span class="sku mono">${esc(p.sku)}</span></div>
          <div class="name">${esc(p.product_name)}</div>
          <div class="row between"><span class="price">${money(p.unit_price)}</span>${badge(p)}</div>
          ${level(p)}
          <div class="muted mono">${p.stock_quantity} / ${p.low_stock_threshold} units (stock / threshold)</div>
          ${actions(p)}
        </article>`).join("")}</div>`;
    } else {
      target.innerHTML = `<div class="card table-wrap"><table>
        <thead><tr><th>SKU</th><th>Product</th><th>Category</th><th>Price</th><th>Stock</th>
          <th>Threshold</th>${canManage() ? "<th>Actions</th>" : ""}</tr></thead>
        <tbody>${list.map((p) => `<tr><td class="mono">${esc(p.sku)}</td>
          <td>${esc(p.product_name)}</td><td>${esc(p.category)}</td>
          <td class="num">${money(p.unit_price)}</td><td>${badge(p)}${level(p)}</td>
          <td class="mono">${p.low_stock_threshold}</td>
          ${canManage() ? `<td>${actions(p)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
    }
  }

  async function refresh() {
    state.products = await api("/api/products");
    draw();
  }

  function openForm(product) {
    const field = (name, label, type, extra = "") => `<label class="field">${label}
      <input class="input" name="${name}" type="${type}" ${extra} required
        value="${esc(product?.[name] ?? "")}"></label>`;
    const body = openDrawer(product ? `Edit ${product.sku}` : "Add product", `
      <form class="stack" novalidate>
        ${field("sku", "SKU", "text", 'placeholder="SKU-127"')}
        ${field("product_name", "Product name", "text")}
        <label class="field">Category<select class="input" name="category">
          ${CATEGORIES.map((c) => `<option ${c === product?.category ? "selected" : ""}>${c}</option>`).join("")}
        </select></label>
        ${field("unit_price", "Unit price (₹)", "number", 'min="0.01" step="0.01"')}
        ${field("stock_quantity", "Stock quantity", "number", 'min="0" step="1"')}
        ${field("low_stock_threshold", "Low-stock threshold", "number", 'min="0" step="1"')}
        <div class="field-error" role="alert"></div>
        <button class="btn btn-primary" type="submit">${product ? "Save changes" : "Add product"}</button>
      </form>`);
    const form = body.querySelector("form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      data.sku = data.sku.trim().toUpperCase();
      data.product_name = data.product_name.trim();
      const blank = Object.values(data).some((value) => value === "");
      for (const key of ["unit_price", "stock_quantity", "low_stock_threshold"]) {
        data[key] = Number(data[key]);
      }
      let problem = "";
      if (blank) problem = "Fill in every field.";
      else if (!/^[A-Z0-9-]{3,20}$/.test(data.sku)) problem = "SKU needs 3–20 letters, digits or hyphens.";
      else if (state.products.some((p) => p.sku === data.sku && p.product_id !== product?.product_id)) {
        problem = "That SKU already exists.";
      } else if (!(data.unit_price > 0)) problem = "Price must be greater than zero.";
      else if (![data.stock_quantity, data.low_stock_threshold].every((n) => Number.isInteger(n) && n >= 0)) {
        problem = "Stock and threshold must be whole numbers, zero or more.";
      }
      form.querySelector(".field-error").textContent = problem;
      if (problem) return;

      const submit = form.querySelector("[type=submit]");
      submit.disabled = true;
      try {
        await api(product ? `/api/products/${product.product_id}` : "/api/products",
          { method: product ? "PUT" : "POST", body: data });
        toast(product ? `Saved ${data.sku}.` : `Added ${data.sku}.`);
        closeDrawer();
        await refresh();
      } catch (error) {
        form.querySelector(".field-error").textContent = error.message;
        submit.disabled = false;
      }
    });
  }

  async function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    const { action, id, status, view } = button.dataset;
    if (status || view) {
      if (status) state.status = status;
      if (view) state.view = view;
      markTabs();
      draw();
    } else if (action === "add") {
      openForm(null);
    } else if (action === "edit") {
      openForm(find(id));
    } else if (action === "less" || action === "more") {
      const input = button.parentElement.querySelector("input");
      const next = Number(input.value) + (action === "more" ? 1 : -1);
      input.value = Math.min(10000, Math.max(1, next));
    } else if (action === "restock") {
      const quantity = Number(button.parentElement.querySelector("input").value);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        return toast("Enter a whole number from 1 to 10000.", "error");
      }
      button.disabled = true;
      try {
        await api(`/api/products/${id}/restock`, { method: "POST", body: { quantity } });
        toast(`Added ${quantity} units to ${find(id).sku}.`);
        await refresh();
      } finally {
        button.disabled = false;
      }
    } else if (action === "delete") {
      const product = find(id);
      if (!confirm(`Delete ${product.sku}, ${product.product_name}?`)) return;
      await api(`/api/products/${id}`, { method: "DELETE" });
      toast(`Deleted ${product.sku}.`);
      await refresh();
    }
  }

  function markTabs() {
    root.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active",
      tab.dataset.status === state.status || tab.dataset.view === state.view));
  }

  Views.inventory = {
    title: "Inventory Catalog",
    subtitle: "Stock levels and prices by product",
    async render(element) {
      root = element;
      root.innerHTML = `
        <div class="row between toolbar">
          <div class="row">
            <input class="input" id="search" type="search" placeholder="Search SKU or name"
              aria-label="Search products" value="${esc(state.search)}">
            <select class="input" id="category" aria-label="Category">
              <option value="">All categories</option>
              ${CATEGORIES.map((c) => `<option ${c === state.category ? "selected" : ""}>${c}</option>`).join("")}
            </select>
          </div>
          ${canManage() ? `<button class="btn btn-primary" data-action="add">+ Add Product</button>`
            : `<span class="pill">Read-only for staff</span>`}
        </div>
        <div class="row between">
          <div class="tabs">
            <button class="tab" data-status="all">All Items</button>
            <button class="tab" data-status="low">Low Stock</button>
            <button class="tab" data-status="out">Out of Stock</button>
          </div>
          <div class="tabs">
            <button class="tab" data-view="grid">Card Grid</button>
            <button class="tab" data-view="table">Table View</button>
          </div>
        </div>
        <div id="catalog"></div>`;
      root.addEventListener("click", (event) => onClick(event).catch(() => {}));
      root.querySelector("#search").addEventListener("input", (event) => {
        state.search = event.target.value;
        draw();
      });
      root.querySelector("#category").addEventListener("change", (event) => {
        state.category = event.target.value;
        draw();
      });
      markTabs();
      await refresh();
    }
  };
})();
