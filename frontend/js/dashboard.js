/* Dashboard: animated KPIs, Chart.js analytics and the restock queue. */
(() => {
  const state = { data: null, days: 30, type: "bar", mode: "value" };
  const charts = {};
  let root = null;

  const KPIS = [
    ["products", "Total Products", "#1B4332", "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"],
    ["valuation", "Total Inventory Valuation", "#2A6F68", "M6 4h12M6 9h12M9 4c8 0 8 10-3 10l9 7"],
    ["alerts", "Low-Stock Alerts", "#D97706", "M12 3l10 18H2zM12 10v5M12 18h.01"],
    ["revenue", "30-Day Total Revenue", "#D96B43", "M3 17l6-6 4 4 8-8M15 7h6v6"]
  ];

  function countUp(element, target, format) {
    const from = Number(element.dataset.value || 0);
    element.dataset.value = target;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      element.textContent = format(target);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const progress = Math.max(0, Math.min((now - start) / 800, 1));
      element.textContent = format(from + (target - from) * (1 - (1 - progress) ** 3));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function drawKpis() {
    const k = state.data.kpis;
    const whole = (v) => Math.round(v).toLocaleString("en-IN");
    const values = {
      products: [k.total_products, whole, "SKUs in the catalog"],
      valuation: [k.valuation, money, "Selling price × units on hand"],
      alerts: [k.low_stock + k.out_of_stock, whole,
        `${k.low_stock} low stock, ${k.out_of_stock} out of stock`],
      revenue: [k.revenue_30d, money,
        `${k.invoice_count} invoices, average ${money(k.average_order)}`]
    };
    Object.entries(values).forEach(([key, [value, format, note]]) => {
      countUp(root.querySelector(`[data-kpi="${key}"]`), value, format);
      root.querySelector(`[data-note="${key}"]`).textContent = note;
    });
  }

  function makeChart(key, config) {
    charts[key]?.destroy();
    charts[key] = new Chart(root.querySelector(`#${key}-chart`), config);
  }

  const options = () => ({
    responsive: true, maintainAspectRatio: false,
    scales: { y: { beginAtZero: true }, x: { grid: { display: false } } }
  });

  function drawCharts() {
    if (!window.Chart) {
      root.querySelectorAll(".chart-box").forEach((box) => {
        box.textContent = "Charts need an internet connection to load Chart.js.";
      });
      return;
    }
    const daily = state.data.daily.slice(-state.days);
    makeChart("sales", {
      type: state.type,
      data: {
        labels: daily.map((d) => new Date(d.date + "T00:00:00")
          .toLocaleDateString("en-IN", { day: "numeric", month: "short" })),
        datasets: [{
          label: "Revenue incl. GST (₹)", data: daily.map((d) => d.revenue),
          backgroundColor: "#1B4332", borderColor: "#1B4332", borderRadius: 6, tension: 0.3
        }]
      },
      options: options()
    });

    const categories = state.data.categories;
    const series = state.mode === "value"
      ? [["30-day revenue, before GST (₹)", "revenue_30d", "#D96B43"],
         ["Stock valuation (₹)", "stock_value", "#2A6F68"]]
      : [["Units sold (30 days)", "units_sold", "#D96B43"],
         ["Stock units", "stock_units", "#2A6F68"]];
    makeChart("category", {
      type: "bar",
      data: {
        labels: categories.map((c) => c.category.split(" ")),
        datasets: series.map(([label, field, color]) => ({
          label, data: categories.map((c) => c[field]),
          backgroundColor: color, borderRadius: 6
        }))
      },
      options: options()
    });
  }

  function drawQueue() {
    const queue = state.data.restock_queue;
    root.querySelector("#queue").innerHTML = !queue.length
      ? `<div class="empty">Every item is above its low-stock threshold.</div>`
      : `<table><thead><tr><th>SKU</th><th>Product</th><th>Status</th>
          <th>Threshold</th><th>Add units</th></tr></thead><tbody>${queue.map((p) => {
          const status = stockState(p);
          const suggested = Math.max(p.low_stock_threshold * 2 - p.stock_quantity, 1);
          return `<tr><td class="mono">${esc(p.sku)}</td><td>${esc(p.product_name)}</td>
            <td><span class="status ${status.key}">${status.label}</span></td>
            <td class="mono">${p.low_stock_threshold}</td>
            <td><div class="row">
              <input class="input mono" style="width:80px" type="number" min="1" max="10000"
                value="${suggested}" aria-label="Units to add for ${esc(p.sku)}">
              <button class="btn btn-primary btn-sm" data-restock="${p.product_id}">+ Restock</button>
            </div></td></tr>`;
        }).join("")}</tbody></table>`;
  }

  async function refresh() {
    state.data = await api("/api/dashboard?days=30");
    if (!root.isConnected) return;
    drawKpis();
    drawCharts();
    drawQueue();
  }

  async function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    const { restock, days, type, mode } = button.dataset;
    if (restock) {
      const quantity = Number(button.previousElementSibling.value);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        return toast("Enter a whole number from 1 to 10000.", "error");
      }
      button.disabled = true;
      try {
        const product = await api(`/api/products/${restock}/restock`,
          { method: "POST", body: { quantity } });
        toast(`Added ${quantity} units to ${product.sku}.`);
        await refresh();
      } finally {
        button.disabled = false;
      }
    } else if (days || type || mode) {
      if (days) state.days = Number(days);
      if (type) state.type = type;
      if (mode) state.mode = mode;
      markTabs();
      drawCharts();
    }
  }

  function markTabs() {
    root.querySelectorAll(".chip").forEach((chip) => {
      const { days, type, mode } = chip.dataset;
      chip.classList.toggle("active",
        Number(days) === state.days || type === state.type || mode === state.mode);
    });
  }

  Views.dashboard = {
    title: "Dashboard & Analytics",
    subtitle: "Stock health and sales for the last 30 days",
    async render(element) {
      root = element;
      root.innerHTML = `
        <div class="grid-4">${KPIS.map(([key, label, color, path]) => `
          <div class="card kpi" style="--accent:${color}">
            <div class="row between"><h3>${label}</h3>${icon(path)}</div>
            <div class="kpi-value" data-kpi="${key}">0</div>
            <div class="muted" data-note="${key}">Loading</div>
          </div>`).join("")}</div>
        <div class="grid-2">
          <div class="card">
            <div class="row between"><h2>Daily sales revenue</h2>
              <div class="chips">
                <button class="chip" data-days="14">14 Days</button>
                <button class="chip" data-days="30">30 Days</button>
                <button class="chip" data-type="bar">Bar</button>
                <button class="chip" data-type="line">Line</button>
              </div></div>
            <div class="chart-box"><canvas id="sales-chart"></canvas></div>
          </div>
          <div class="card">
            <div class="row between"><h2>Category performance</h2>
              <div class="chips">
                <button class="chip" data-mode="value">Revenue vs Valuation</button>
                <button class="chip" data-mode="units">Stock vs Sold Units</button>
              </div></div>
            <div class="chart-box"><canvas id="category-chart"></canvas></div>
          </div>
        </div>
        <div class="card"><h2>Restock queue</h2><div class="table-wrap" id="queue"></div></div>`;
      root.addEventListener("click", (event) => onClick(event).catch(() => {}));
      markTabs();
      await refresh();
    }
  };
})();
