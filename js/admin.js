(function () {
  "use strict";

  // Mantém em sincronia com DEFAULT_HORARIOS em app.py
  const DEFAULT_HORARIOS_JS = ["10:00", "14:00", "16:00"];

  const loginScreen = document.getElementById("login-screen");
  const adminShell = document.getElementById("admin-shell");
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");
  const logoutBtn = document.getElementById("logout-btn");
  const toastEl = document.getElementById("toast");

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  async function api(path, options) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    let body = null;
    try { body = await res.json(); } catch (_e) { /* sem corpo */ }
    if (!res.ok) {
      const msg = (body && body.erro) || `Erro ${res.status}`;
      throw new Error(msg);
    }
    return body;
  }

  // ---------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------
  async function checkSession() {
    try {
      const data = await api("/api/admin/session");
      if (data.autenticado) {
        loginScreen.hidden = true;
        adminShell.hidden = false;
        initDashboard();
      } else {
        loginScreen.hidden = false;
        adminShell.hidden = true;
      }
    } catch (_e) {
      loginScreen.hidden = false;
      adminShell.hidden = true;
    }
  }

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.textContent = "";
    const senha = document.getElementById("login-senha").value;
    try {
      await api("/api/admin/login", { method: "POST", body: JSON.stringify({ senha }) });
      document.getElementById("login-senha").value = "";
      loginScreen.hidden = true;
      adminShell.hidden = false;
      initDashboard();
    } catch (err) {
      loginError.textContent = "Senha incorreta. Tente novamente.";
    }
  });

  logoutBtn.addEventListener("click", async () => {
    await api("/api/admin/logout", { method: "POST" });
    location.reload();
  });

  // ---------------------------------------------------------------------
  // Dashboard init (só roda uma vez, após login confirmado)
  // ---------------------------------------------------------------------
  let dashboardStarted = false;
  function initDashboard() {
    if (dashboardStarted) return;
    dashboardStarted = true;
    const reloadAgenda = setupAgenda();
    const reloadPedidos = setupPedidos();
    setupTabs({ agenda: reloadAgenda, pedidos: reloadPedidos });
  }

  function setupTabs(onActivate) {
    const tabButtons = document.querySelectorAll(".admin-tab-btn");
    const panels = {
      agenda: document.getElementById("panel-agenda"),
      pedidos: document.getElementById("panel-pedidos"),
    };
    tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        tabButtons.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const key = btn.dataset.tab;
        Object.entries(panels).forEach(([panelKey, panel]) => {
          panel.hidden = panelKey !== key;
        });
        if (onActivate[key]) onActivate[key]();
      });
    });
  }

  // ---------------------------------------------------------------------
  // Agenda tab
  // ---------------------------------------------------------------------
  function setupAgenda() {
    const weekdaysEl = document.getElementById("cal-weekdays");
    const gridEl = document.getElementById("cal-grid");
    const headEl = document.getElementById("cal-head");
    const prevBtn = document.getElementById("cal-prev");
    const nextBtn = document.getElementById("cal-next");
    const editorEl = document.getElementById("day-editor");

    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth();
    let statusMap = {};
    let selectedDate = null;

    async function load() {
      const mes = `${year}-${String(month + 1).padStart(2, "0")}`;
      statusMap = await api(`/api/admin/dias?mes=${mes}`);
      renderCalendar({
        weekdaysEl, gridEl, headTextEl: headEl, year, month, statusMap,
        clickable: true,
        onDayClick: (dateStr) => selectDay(dateStr),
      });
      if (selectedDate && selectedDate.slice(0, 7) === mes) {
        renderEditor(selectedDate);
      }
    }

    function selectDay(dateStr) {
      selectedDate = dateStr;
      renderEditor(dateStr);
    }

    async function renderEditor(dateStr) {
      editorEl.innerHTML = `<p class="day-editor-empty">Carregando...</p>`;
      let entry;
      try {
        entry = await api(`/api/admin/dias/${dateStr}`);
      } catch (err) {
        editorEl.innerHTML = `<p class="day-editor-empty">Erro ao carregar esse dia.</p>`;
        return;
      }
      if (selectedDate !== dateStr) return; // usuária já clicou em outro dia enquanto carregava

      const status = entry.status;
      const nota = entry.nota || "";
      const usandoPadrao = entry.usando_padrao;
      let horariosLocal = (entry.horarios || []).slice();
      const [y, m, d] = dateStr.split("-").map(Number);
      const label = new Date(y, m - 1, d).toLocaleDateString("pt-BR", {
        weekday: "long", day: "2-digit", month: "long", year: "numeric",
      });

      editorEl.innerHTML = `
        <h4>${label}</h4>
        <p class="muted">Defina a disponibilidade desse dia.</p>
        <div class="status-options">
          <label class="status-option ${status === "disponivel" ? "checked" : ""}">
            <input type="radio" name="dia-status" value="disponivel" ${status === "disponivel" ? "checked" : ""}>
            Disponível
          </label>
          <label class="status-option ${status === "ocupado" ? "checked" : ""}">
            <input type="radio" name="dia-status" value="ocupado" ${status === "ocupado" ? "checked" : ""}>
            Ocupado
          </label>
          <label class="status-option ${status === "bloqueado" ? "checked" : ""}">
            <input type="radio" name="dia-status" value="bloqueado" ${status === "bloqueado" ? "checked" : ""}>
            Sem atendimento (folga/bloqueio)
          </label>
        </div>

        <div class="form-field-label-row">
          <label class="form-field-label" style="margin-bottom:0;">Horários disponíveis nesse dia</label>
          ${usandoPadrao ? '<span class="muted" style="font-size:0.72rem;">padrão, ainda não personalizado</span>' : ""}
        </div>
        <div class="horario-chip-list" id="horario-chip-list"></div>
        <div class="horario-add-row">
          <input type="time" id="dia-novo-horario">
          <button type="button" class="btn btn--outline btn--sm" id="dia-add-horario">Adicionar</button>
        </div>
        <button type="button" class="card-link" id="dia-usar-padrao" style="margin-top:10px; background:none; border:none; cursor:pointer; padding:0;">Usar horário padrão (10:00, 14:00, 16:00)</button>

        <div class="form-field" style="margin-top:20px;">
          <label for="dia-nota">Nota interna (só você vê)</label>
          <textarea id="dia-nota" placeholder="Ex: 2 clientes confirmadas de manhã">${nota}</textarea>
        </div>
        <div class="day-editor-actions">
          <button type="button" class="btn btn--primary btn--sm" id="dia-salvar">Salvar</button>
        </div>
      `;

      const chipListEl = editorEl.querySelector("#horario-chip-list");

      function renderChips() {
        if (!horariosLocal.length) {
          chipListEl.innerHTML = `<span class="muted" style="font-size:0.8rem;">Nenhum horário definido ainda.</span>`;
          return;
        }
        chipListEl.innerHTML = horariosLocal
          .map((h) => `<span class="horario-chip horario-chip--removable" data-h="${h}">${h} <b>×</b></span>`)
          .join("");
        chipListEl.querySelectorAll(".horario-chip").forEach((chip) => {
          chip.addEventListener("click", () => {
            horariosLocal = horariosLocal.filter((h) => h !== chip.dataset.h);
            renderChips();
          });
        });
      }
      renderChips();

      editorEl.querySelector("#dia-add-horario").addEventListener("click", () => {
        const input = editorEl.querySelector("#dia-novo-horario");
        const valor = input.value;
        if (!valor) return;
        if (!horariosLocal.includes(valor)) {
          horariosLocal.push(valor);
          horariosLocal.sort();
          renderChips();
        }
        input.value = "";
      });

      editorEl.querySelector("#dia-usar-padrao").addEventListener("click", () => {
        horariosLocal = [...DEFAULT_HORARIOS_JS];
        renderChips();
      });

      editorEl.querySelectorAll(".status-option").forEach((label) => {
        label.addEventListener("click", () => {
          editorEl.querySelectorAll(".status-option").forEach((l) => l.classList.remove("checked"));
          label.classList.add("checked");
        });
      });

      editorEl.querySelector("#dia-salvar").addEventListener("click", async () => {
        const novoStatus = editorEl.querySelector('input[name="dia-status"]:checked').value;
        const novaNota = editorEl.querySelector("#dia-nota").value;
        try {
          await api(`/api/admin/dias/${dateStr}`, {
            method: "PUT",
            body: JSON.stringify({ status: novoStatus, nota: novaNota, horarios: horariosLocal }),
          });
          showToast("Dia atualizado.");
          await load();
        } catch (err) {
          showToast(err.message || "Erro ao salvar.");
        }
      });
    }

    prevBtn.addEventListener("click", () => {
      month -= 1;
      if (month < 0) { month = 11; year -= 1; }
      load();
    });
    nextBtn.addEventListener("click", () => {
      month += 1;
      if (month > 11) { month = 0; year += 1; }
      load();
    });

    load();
    return load;
  }

  // ---------------------------------------------------------------------
  // Pedidos tab
  // ---------------------------------------------------------------------
  function setupPedidos() {
    const novoBtn = document.getElementById("novo-pedido-btn");
    const cancelarBtn = document.getElementById("cancelar-pedido-btn");
    const formPanel = document.getElementById("pedido-form-panel");
    const form = document.getElementById("pedido-form");
    const formTitle = document.getElementById("pedido-form-title");
    const tbody = document.getElementById("pedidos-tbody");
    const emptyState = document.getElementById("pedidos-empty");
    const countEl = document.getElementById("pedidos-count");

    const STATUS_LABEL = {
      pendente: "Pendente",
      confirmado: "Confirmado",
      concluido: "Concluído",
      cancelado: "Cancelado",
    };

    function resetForm() {
      form.reset();
      document.getElementById("pedido-id").value = "";
      document.getElementById("pedido-marcar-ocupado").checked = true;
      formTitle.textContent = "Novo pedido";
    }

    function openForm() {
      formPanel.hidden = false;
      formPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    novoBtn.addEventListener("click", () => {
      resetForm();
      openForm();
    });
    cancelarBtn.addEventListener("click", () => {
      formPanel.hidden = true;
      resetForm();
    });

    function formatDataBR(iso) {
      const [y, m, d] = iso.split("-");
      return `${d}/${m}/${y}`;
    }

    function renderRows(pedidos) {
      tbody.innerHTML = "";
      countEl.textContent = pedidos.length
        ? `${pedidos.length} pedido${pedidos.length > 1 ? "s" : ""}`
        : "";
      emptyState.hidden = pedidos.length > 0;

      pedidos
        .slice()
        .sort((a, b) => a.data.localeCompare(b.data))
        .forEach((p) => {
          const tr = document.createElement("tr");
          tr.innerHTML = `
            <td>${formatDataBR(p.data)}</td>
            <td>${p.cliente_nome}</td>
            <td>${p.cliente_whatsapp || "—"}</td>
            <td>${p.servico || "—"}</td>
            <td><span class="status-pill status-pill--${p.status}">${STATUS_LABEL[p.status] || p.status}</span></td>
            <td class="wrap">${p.observacoes || "—"}</td>
            <td class="row-actions">
              <button type="button" data-action="editar">Editar</button>
              <button type="button" data-action="excluir" class="danger">Excluir</button>
            </td>
          `;
          tr.querySelector('[data-action="editar"]').addEventListener("click", () => {
            document.getElementById("pedido-id").value = p.id;
            document.getElementById("pedido-nome").value = p.cliente_nome;
            document.getElementById("pedido-whatsapp").value = p.cliente_whatsapp || "";
            document.getElementById("pedido-servico").value = p.servico || "Tatuagem";
            document.getElementById("pedido-data").value = p.data;
            document.getElementById("pedido-status").value = p.status;
            document.getElementById("pedido-observacoes").value = p.observacoes || "";
            document.getElementById("pedido-marcar-ocupado").checked = false;
            formTitle.textContent = "Editar pedido";
            openForm();
          });
          tr.querySelector('[data-action="excluir"]').addEventListener("click", async () => {
            if (!confirm(`Excluir o pedido de ${p.cliente_nome}?`)) return;
            try {
              await api(`/api/admin/pedidos/${p.id}`, { method: "DELETE" });
              showToast("Pedido excluído.");
              loadPedidos();
            } catch (err) {
              showToast(err.message || "Erro ao excluir.");
            }
          });
          tbody.appendChild(tr);
        });
    }

    async function loadPedidos() {
      const pedidos = await api("/api/admin/pedidos");
      renderRows(pedidos);
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("pedido-id").value;
      const payload = {
        cliente_nome: document.getElementById("pedido-nome").value.trim(),
        cliente_whatsapp: document.getElementById("pedido-whatsapp").value.trim(),
        servico: document.getElementById("pedido-servico").value,
        data: document.getElementById("pedido-data").value,
        status: document.getElementById("pedido-status").value,
        observacoes: document.getElementById("pedido-observacoes").value.trim(),
        marcar_ocupado: document.getElementById("pedido-marcar-ocupado").checked,
      };
      try {
        if (id) {
          await api(`/api/admin/pedidos/${id}`, { method: "PUT", body: JSON.stringify(payload) });
          showToast("Pedido atualizado.");
        } else {
          await api("/api/admin/pedidos", { method: "POST", body: JSON.stringify(payload) });
          showToast("Pedido cadastrado.");
        }
        formPanel.hidden = true;
        resetForm();
        loadPedidos();
      } catch (err) {
        showToast(err.message || "Erro ao salvar pedido.");
      }
    });

    loadPedidos();
    return loadPedidos;
  }

  checkSession();
})();
