/* User and role management (ADMIN only; the API enforces this too). */
(() => {
  const ROLES = ["ADMIN", "OWNER", "STAFF"];
  let root = null;
  let users = [];

  const roleOptions = (selected) => ROLES.map((role) =>
    `<option ${role === selected ? "selected" : ""}>${role}</option>`).join("");

  async function refresh() {
    users = await api("/api/users");
    root.querySelector("#users").innerHTML = `<table>
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Created</th><th></th></tr></thead>
      <tbody>${users.map((u) => {
        const self = u.user_id === session.user.user_id;
        return `<tr>
          <td><strong>${esc(u.full_name)}</strong> ${self ? '<span class="pill">You</span>' : ""}</td>
          <td class="mono">${esc(u.email)}</td>
          <td><select class="input" data-role="${u.user_id}" ${self ? "disabled" : ""}
            aria-label="Role for ${esc(u.full_name)}">${roleOptions(u.role)}</select></td>
          <td>${formatDate(u.created_at)}</td>
          <td><button class="btn btn-sm btn-danger" data-delete="${u.user_id}"
            ${self ? "disabled" : ""}>Delete</button></td>
        </tr>`;
      }).join("")}</tbody></table>`;
  }

  function openForm() {
    const field = (name, label, type, extra) => `<label class="field">${label}
      <input class="input" name="${name}" type="${type}" ${extra} required></label>`;
    const body = openDrawer("Create account", `<form class="stack">
      ${field("full_name", "Full name", "text", 'minlength="2" maxlength="80"')}
      ${field("email", "Email", "email", 'maxlength="120" autocomplete="off"')}
      ${field("password", "Password (8 characters or more)", "password",
        'minlength="8" maxlength="128" autocomplete="new-password"')}
      <label class="field">Role<select class="input" name="role">${roleOptions("STAFF")}</select></label>
      <button class="btn btn-primary" type="submit">Create account</button>
    </form>`);
    const form = body.querySelector("form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector("[type=submit]");
      submit.disabled = true;
      try {
        const user = await api("/api/users",
          { method: "POST", body: Object.fromEntries(new FormData(form)) });
        toast(`Created account for ${user.full_name}.`);
        closeDrawer();
        await refresh();
      } catch {
        submit.disabled = false; // api() has already shown the reason
      }
    });
  }

  async function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.id === "new-user") return openForm();
    const id = Number(button.dataset.delete);
    if (!id) return;
    const user = users.find((u) => u.user_id === id);
    if (!confirm(`Delete the account for ${user.full_name}?`)) return;
    await api(`/api/users/${id}`, { method: "DELETE" });
    toast(`Deleted ${user.full_name}.`);
    await refresh();
  }

  async function onRoleChange(event) {
    const { role } = event.target.dataset;
    if (!role) return;
    try {
      const user = await api(`/api/users/${role}/role`,
        { method: "PUT", body: { role: event.target.value } });
      toast(`${user.full_name} is now ${user.role}.`);
    } finally {
      await refresh(); // restores the old value if the change was rejected
    }
  }

  Views.users = {
    title: "User Management",
    subtitle: "Accounts and roles",
    async render(element) {
      root = element;
      root.innerHTML = `
        <div class="row between">
          <div class="muted">Accounts with past sales cannot be deleted.</div>
          <button class="btn btn-primary" id="new-user">+ Create User</button>
        </div>
        <div class="card table-wrap" id="users"><div class="empty">Loading accounts</div></div>`;
      root.addEventListener("click", (event) => onClick(event).catch(() => {}));
      root.addEventListener("change", (event) => onRoleChange(event).catch(() => {}));
      await refresh();
    }
  };
})();
