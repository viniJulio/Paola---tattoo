// Componente de calendário reutilizado pela agenda pública e pelo admin.
// Não usa nenhuma lib externa — apenas monta uma grade de dias do mês.

const MESES_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const DIAS_SEMANA_PT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function isoDate(year, month, day) {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function todayISO() {
  const d = new Date();
  return isoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function mesRef(year, month) {
  return `${year}-${pad2(month + 1)}`;
}

/**
 * Renderiza um mês num container.
 * @param {Object} opts
 * @param {HTMLElement} opts.weekdaysEl
 * @param {HTMLElement} opts.gridEl
 * @param {HTMLElement} [opts.headTextEl]
 * @param {number} opts.year
 * @param {number} opts.month  0-11
 * @param {Object} opts.statusMap  { 'YYYY-MM-DD': 'ocupado' | 'bloqueado' | {status, nota} }
 * @param {boolean} [opts.clickable]
 * @param {(dateStr: string, status: string) => void} [opts.onDayClick]
 */
function renderCalendar(opts) {
  const { weekdaysEl, gridEl, headTextEl, year, month, statusMap, clickable, onDayClick } = opts;

  if (headTextEl) {
    headTextEl.textContent = `${MESES_PT[month]} ${year}`;
  }

  if (weekdaysEl && !weekdaysEl.dataset.filled) {
    weekdaysEl.innerHTML = DIAS_SEMANA_PT.map((d) => `<span>${d}</span>`).join("");
    weekdaysEl.dataset.filled = "1";
  }

  gridEl.innerHTML = "";
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = todayISO();

  for (let i = 0; i < firstWeekday; i++) {
    const empty = document.createElement("div");
    empty.className = "calendar-day is-empty";
    gridEl.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = isoDate(year, month, day);
    const entry = statusMap[dateStr];
    const status = typeof entry === "string" ? entry : entry ? entry.status : "disponivel";

    const cell = document.createElement("div");
    cell.className = "calendar-day";
    if (status !== "disponivel") cell.classList.add(`status-${status}`);
    if (dateStr < today) cell.classList.add("is-past");
    if (dateStr === today) cell.classList.add("is-today");
    if (clickable) {
      cell.classList.add("is-clickable");
      cell.addEventListener("click", () => onDayClick && onDayClick(dateStr, status));
    }
    cell.textContent = String(day);
    cell.dataset.date = dateStr;
    gridEl.appendChild(cell);
  }
}
