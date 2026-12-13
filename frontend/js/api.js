/* Shared API client, session, toasts, drawer and formatting helpers. */
const TOKEN_KEY = "stockledger_token";
const USER_KEY = "stockledger_user";
const Views = {}; // each screen registers { title, subtitle, render(element) }

function readUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; }
}
const session = { user: readUser() };
const canManage = () => ["ADMIN", "OWNER"].includes(session.user?.role);

function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.location.replace("/login.html");
}

async function api(path, { method = "GET", body } = {}) {
  const headers = { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    toast("Cannot reach the server. Check that uvicorn is running.", "error");
    throw new Error("Network error");
  }
  if (response.status === 401) {
    signOut();
    throw new Error("Session expired");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    let message = data.detail || `Request failed (HTTP ${response.status}).`;
    if (Array.isArray(message)) {
      message = message.map((e) => `${e.loc.at(-1)}: ${e.msg}`).join("; ");
    }
    toast(message, "error");
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

function toast(message, type = "success") {
  const item = document.createElement("div");
  item.className = `toast ${type}`;
  item.textContent = message;
  document.getElementById("toasts").append(item);
  setTimeout(() => item.remove(), 4200);
}

const esc = (value) => String(value ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const money = (value) => "₹" + Number(value).toLocaleString("en-IN", {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});

function formatDate(text) {
  return new Date(text.replace(" ", "T") + "+05:30").toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  });
}

const CATEGORIES = ["Stationery", "Office Supplies", "Computer Accessories",
  "Packaging", "Daily Essentials"];
const CATEGORY_PATHS = {
  "Stationery": "M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3",
  "Office Supplies": "M3 7h7l2 3h9v10H3zM3 7V5h6l1 2",
  "Computer Accessories": "M4 5h16v11H4zM2 20h20M9 16v4M15 16v4",
  "Packaging": "M12 3l9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9",
  "Daily Essentials": "M6 8h12l-1 13H7zM9 8V5a3 3 0 0 1 6 0v3"
};

const icon = (path, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="${path}"/></svg>`;

const categoryTile = (category) =>
  `<span class="icon-tile cat-${category.toLowerCase().replace(/ /g, "-")}">
    ${icon(CATEGORY_PATHS[category] || CATEGORY_PATHS.Packaging)}</span>`;

function stockState(product) {
  if (product.stock_quantity === 0) return { key: "out", label: "Out of Stock" };
  if (product.stock_quantity <= product.low_stock_threshold) {
    return { key: "low", label: `${product.stock_quantity} left` };
  }
  return { key: "ok", label: `${product.stock_quantity} in stock` };
}

/* Slide-over drawer */
let drawerReturnFocus = null;

function openDrawer(title, html) {
  const drawer = document.getElementById("drawer");
  if (!drawer.classList.contains("open")) drawerReturnFocus = document.activeElement;
  document.getElementById("drawer-title").textContent = title;
  const body = document.getElementById("drawer-body");
  body.innerHTML = html;
  body.scrollTop = 0;
  drawer.classList.add("open");
  document.getElementById("backdrop").classList.add("open");
  setTimeout(() => document.getElementById("drawer-close").focus(), 50);
  return body;
}

function closeDrawer() {
  if (!document.getElementById("drawer").classList.contains("open")) return;
  document.getElementById("drawer").classList.remove("open");
  document.getElementById("backdrop").classList.remove("open");
  drawerReturnFocus?.focus();
}
