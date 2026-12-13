/* Architecture & Research: literature survey, SRS, live schema and QA runner. */
(() => {
  const TABS = [["survey", "Existing Systems & Literature Survey"],
    ["srs", "SRS & 3-Tier Architecture"], ["schema", "Live 4-Table Schema & ERD"],
    ["qa", "API & Boundary QA"]];
  let current = "survey";
  let results = null;
  let root = null;

  const table = (headings, data) => `<div class="card table-wrap"><table>
    <thead><tr>${headings.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
    <tbody>${data.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>`;

  // Vendor plans change: figures below were checked in December 2026.
  const SYSTEMS = [
    ["Manual / Excel", "Paper or local file", "Little or no extra cost", "Manual checks or hand-built formulas", "No built-in counter roles", "Stock and bills are reconciled by hand"],
    ["TallyPrime", "Desktop, works offline", "Paid; single-user lifetime ₹22,500 + GST", "Reorder levels", "User roles and access levels", "Broad accounting suite with more to learn"],
    ["Zoho Inventory", "Cloud", "Free: 50 orders a month, 1 user; paid plans above", "Reorder points", "User access by role", "Plans are capped by monthly orders"],
    ["Vyapar", "Desktop and mobile", "Free option; paid desktop from about ₹3,399 a year", "Low-stock alerts", "Staff role permissions", "Features vary by plan and platform"],
    ["Odoo Inventory", "Cloud or self-hosted", "Free Community edition; paid Enterprise", "Reordering rules", "Detailed access rights", "Modular ERP that needs configuration"],
    ["<strong>StockLedger (Proposed)</strong>", "Local web app", "Open-source stack", "Threshold alerts and restock queue", "Admin, Owner, Staff", "Focused scope: one store, no full accounting"]
  ];

  // [authors, title, venue, contribution, identified gap]
  const PAPERS = [
    ["Goel et al. (2025)", "BillWise Pro: A Web-Based Solution for Streamlined Billing and Inventory Management in SMEs", "ResearchGate / Book Chapter, Nov 2025", "Full-stack web app joining billing, real-time stock updates, invoicing and financial dashboards. Reports 40% fewer manual errors and 35% higher SME productivity.", "Lacks granular Staff vs. Owner role separation."],
    ["Singh et al. (2024)", "Web-Based Inventory, Stock Monitoring and Control System Powered by Local Encrypted Web Server", "18th INDIACom (IEEE), pp. 741–744. DOI: 10.23919/INDIACom61295.2024.10498795", "Browser-based client-server platform that removes desktop installation overhead while securing stock data.", "Lacks interactive visual sales trend charts and analytics."],
    ["IJITCE Authors (2025)", "Smart Inventory and Sales Management System for Perishable Farm Products using a Web-based ERP Framework", "IJITCE 13(2s), pp. 131–138, June 2025. DOI: 10.62647/IJITCE2025V13I2sPP131-138", "Agile SDLC with React, Django and PostgreSQL; shows that an open-source stack scales for small businesses.", "Multi-tenant SaaS and expiry-batch tracking add needless complexity for general small retail."],
    ["Tanaman et al. (2023)", "Web-based Inventory Management System", "IJSAIT 12(5), pp. 44–48, Oct 2023. DOI: 10.30534/ijsait/2023/021252023", "Centralised web app replacing paper registers to reduce stock discrepancies and speed up daily reporting.", "Basic UI and no automated low-stock threshold alerts."],
    ["CTICTR Authors (2025)", "Design and Implementation of a Web-Based Inventory Management System", "Current Trends in Information Communication Technology Research, Sept 2025", "3-tier web system with role-based access control and automated low-stock alerts.", "Stock monitoring and billing are separate workflows, without atomic deduction at checkout."],
    ["Kumar et al. (2026)", "SMARTFLOW: A Web-Based Smart Inventory Management System with AI-Assisted Demand Forecasting", "IJSET, Sept 2026", "Lightweight React, Python and PostgreSQL architecture tailored to small retail shops.", "AI forecasting needs large sales histories that newly digitised stores do not have."]
  ];

  const GAPS = [
    ["Role separation", "Admin, Owner and Staff permissions enforced by the API with JWT."],
    ["Visibility", "Sales and category charts, plus low-stock and out-of-stock alerts."],
    ["Billing linked to stock", "One ACID transaction records the sale and deducts stock."],
    ["Right-sized design", "Four tables and simple thresholds, with no training data or SaaS overhead."]
  ];

  const INSTITUTION = [
    ["Institution", "HKBK College of Engineering, Nagawara, Bengaluru – 560 045 (Affiliated to VTU)"],
    ["Department", "Department of Information Science and Engineering (ISE)"],
    ["Project title", "Digital Inventory and Sales Management System"],
    ["Team members", "1. N Mohammed Fareed (1HK24IS076)<br>2. Rihab Shariff (1HK24IS091)<br>3. R Sarvesh (1HK24IS086)<br>4. P Pavan Kumar (1HK24IS080)"],
    ["Project guide", "Dr. Mohammed Aamir Almas, Associate Professor"],
    ["Project coordinator", "Dr. V. Balaji Vijayan"],
    ["PARC members", "Dr. R. Dinesh &amp; Dr. Mohammed Aamir Almas"],
    ["HOD – ISE", "Dr. A. Syed Mustafa"]
  ];

  const SRS = [
    ["Processor", "Dual-core 2 GHz or better", "Hardware"],
    ["Memory and storage", "4 GB RAM, 500 MB free disk", "Hardware"],
    ["Display and printer", "1366 × 768 or higher; printer for invoices (optional)", "Hardware"],
    ["Server", "Python 3.10+, FastAPI, Uvicorn, Pydantic", "Software"],
    ["Database", "SQLite 3 with foreign keys on", "Software"],
    ["Client", "Current Chrome, Edge or Firefox; HTML, CSS, JavaScript, Chart.js", "Software"],
    ["Security", "HS256 JWT, salted PBKDF2-SHA256 passwords, role checks", "Software"]
  ];

  const ENDPOINTS = [
    ["POST", "/api/auth/login", "Public"], ["GET", "/api/auth/me", "All roles"],
    ["GET", "/api/products", "All roles"], ["POST", "/api/products", "Admin, Owner"],
    ["PUT / DELETE", "/api/products/{id}", "Admin, Owner"],
    ["POST", "/api/products/{id}/restock", "Admin, Owner"],
    ["POST", "/api/sales/checkout", "All roles"], ["GET", "/api/sales, /api/sales/{id}", "All roles"],
    ["GET", "/api/customers, /api/customers/{phone}/history", "All roles"],
    ["GET", "/api/dashboard", "Admin, Owner"], ["GET / POST", "/api/users", "Admin"],
    ["PUT", "/api/users/{id}/role", "Admin"], ["DELETE", "/api/users/{id}", "Admin"],
    ["GET", "/api/system/schema-stats", "All roles"],
    ["POST", "/api/system/run-qa-tests", "All roles"]
  ];

  const renderers = {
    survey: () => `<h2>Comparison with existing systems</h2>
      ${table(["System", "Deployment", "Cost", "Low-stock handling", "Roles", "Consideration"], SYSTEMS)}
      <div class="muted">Vendor prices and features checked December 2026; confirm with each vendor.</div>
      <h2>Research papers reviewed</h2>
      <div class="grid-2">${PAPERS.map(([authors, title, venue, work, gap]) => `
        <article class="card stack"><div><strong>${authors}</strong><h3>${title}</h3>
          <div class="muted">${venue}</div></div><div>${work}</div>
          <div><strong>Gap:</strong> ${gap}</div></article>`).join("")}</div>
      <h2>Four research gaps addressed</h2>
      <div class="grid-4">${GAPS.map(([name, answer]) =>
        `<div class="card"><h3>${name}</h3><div>${answer}</div></div>`).join("")}</div>`,

    srs: () => `${table(["Academic project", ""], INSTITUTION)}
      <h2>3-tier architecture</h2>
      <div>
        <div class="tier"><h3>Tier 1: Presentation</h3>HTML, CSS, Vanilla JavaScript, Chart.js</div>
        <div class="arch-link">↕ JSON over HTTP, Bearer JWT</div>
        <div class="tier"><h3>Tier 2: Application</h3>FastAPI REST, Pydantic validation, JWT role checks, ACID checkout</div>
        <div class="arch-link">↕ Parameterised SQL</div>
        <div class="tier"><h3>Tier 3: Data</h3>SQLite: users, products, sales, sale_items</div>
      </div>
      <h2>Software requirements specification</h2>
      ${table(["Requirement", "Specification", "Type"], SRS)}`,

    schema: async () => {
      const data = await api("/api/system/schema-stats");
      return `<div class="card">
          <strong>Relationships (one to many):</strong> users → sales, sales → sale_items,
          products → sale_items. Foreign keys are ${data.foreign_keys_on ? "ON" : "OFF"}.</div>
        <div class="grid-2">${data.tables.map((t) => {
          const links = Object.fromEntries(t.foreign_keys.map((k) => [k.from, `${k.table}.${k.to}`]));
          return `<article class="card stack">
            <div class="row between"><h2 class="mono">${esc(t.name)}</h2>
              <span class="pill mono">${t.row_count} rows</span></div>
            <div>${t.columns.map((c) => `<div class="row mono">${esc(c.name)}
              <span class="muted">${esc(c.type)}</span>
              ${c.pk ? '<span class="key">PK</span>' : ""}
              ${links[c.name] ? `<span class="key fk">FK → ${esc(links[c.name])}</span>` : ""}
            </div>`).join("")}</div>
            <pre>${esc(t.ddl)}</pre></article>`;
        }).join("")}</div>`;
    },

    qa: () => `<div class="card stack">
        <div class="row between"><h2>Boundary and QA tests</h2>
          <button class="btn btn-primary" data-run>Run Live Boundary &amp; QA Verification Tests</button></div>
        ${!results ? `<div class="muted">No run yet.</div>`
          : `<strong>${results.passed} of ${results.total} tests passed</strong>
            ${results.results.map((r) => `<div class="row between">
              <div><strong>${esc(r.name)}</strong><div class="muted">${esc(r.detail)}</div></div>
              <div class="row"><span class="mono">HTTP ${r.actual ?? "not sent"}, expected ${r.expected}, ${r.duration_ms} ms</span>
                <span class="pill result-${r.status.toLowerCase()}">${r.status}</span></div>
            </div>`).join("")}`}
      </div>
      <h2>REST API reference</h2>
      ${table(["Method", "Endpoint", "Access"],
        ENDPOINTS.map(([m, path, access]) => [m, `<span class="mono">${path}</span>`, access]))}`
  };

  async function draw() {
    const tab = current;
    root.querySelectorAll("[data-tab]").forEach((button) =>
      button.classList.toggle("active", button.dataset.tab === tab));
    const html = await renderers[tab]();
    if (tab === current) root.querySelector("#panel").innerHTML = html;
  }

  async function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.tab) {
      current = button.dataset.tab;
      await draw();
    } else if ("run" in button.dataset) {
      button.disabled = true;
      button.textContent = "Running tests";
      try {
        results = await api("/api/system/run-qa-tests", { method: "POST" });
        toast(`${results.passed} of ${results.total} QA tests passed.`,
          results.passed === results.total ? "success" : "error");
      } finally {
        await draw();
      }
    }
  }

  Views.viva = {
    title: "Architecture & Research",
    subtitle: "Literature survey, design and live verification",
    async render(element) {
      root = element;
      root.innerHTML = `<div class="tabs">${TABS.map(([id, label]) =>
        `<button class="tab" data-tab="${id}">${label}</button>`).join("")}</div>
        <div class="stack" id="panel"></div>`;
      root.addEventListener("click", (event) => onClick(event).catch(() => {}));
      await draw();
    }
  };
})();
