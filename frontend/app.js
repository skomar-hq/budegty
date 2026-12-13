// ============================================================================
// Budget à deux — V2 — Front (GitHub Pages, statique)
// ----------------------------------------------------------------------------
// Deux modes :
//   * Supabase : si window.BUDGET_A_DEUX_CONFIG contient SUPABASE_URL et
//     SUPABASE_ANON_KEY, un écran de connexion s'affiche ; une fois
//     connecté, les lectures/écritures passent par Supabase
//     (Postgres + Auth + Realtime). Voir README.md.
//   * Démo : sinon, tout est stocké dans localStorage
//     (clé « budgetADeuxV2Demo »). Aucune requête réseau.
// Montants en cents dans l'état, affichés en $ CAD (fr-CA).
// Règle de partage 50/50 : un poste commun compte pour moitié dans le
// budget de chaque personne ; le montant dû d'une carte commune est
// partagé 50/50. Voir shareFor() et cardShare().
// ============================================================================

const CONFIG = window.BUDGET_A_DEUX_CONFIG || {};
const HAS_SUPABASE = Boolean(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
const DEMO_KEY = "budgetADeuxV2Demo";
const GOLD = "#c9a227";

// Palette de 41 couleurs d'enveloppes (V1) + doré par défaut.
export const ENVELOPE_COLORS = [
  "#c9a227","#d9a441","#e8c15a","#b8860b","#8a6d00",
  "#e07a3f","#d95d39","#c0392b","#e74c3c","#f39c12",
  "#e91e63","#d63384","#9b59b6","#7d3c98","#6c3483",
  "#3498db","#2e86c1","#1a5276","#5dade2","#2980b9",
  "#1abc9c","#16a085","#27ae60","#229954","#2ecc71",
  "#17a589","#48c9b0","#a3e4d7","#7f8c8d","#95a5a6",
  "#5d6d7e","#34495e","#2c3e50","#6e4b2a","#8d6e63",
  "#a1887f","#d7ccc8","#f5c6a5","#f9e79f","#fdebd0","#ffffff"
];

let supabase = null;
let supabaseLoadFailed = false;
if (HAS_SUPABASE) {
  // Chargement dynamique : en mode démo, le SDK n'est jamais téléchargé.
  try {
    const { createClient } = await import(
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
    );
    supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  } catch (err) {
    console.error("[Budget à deux] SDK Supabase indisponible :", err);
    supabaseLoadFailed = true;
  }
}

// ---------------------------------------------------------------------------
// Session et synchronisation Supabase
// ---------------------------------------------------------------------------
const CACHE_KEY_PREFIX = "budgetADeuxV2Cache:";
let currentUser = null;      // utilisateur Supabase connecté (null en démo)
let HOUSEHOLD_ID = null;     // foyer de l'utilisateur connecté
let myOwnerKey = "person1";  // clé de l'utilisateur dans son foyer
let settingsRowId = null;    // ligne settings du foyer (Supabase)
let realtimeChannel = null;
let suppressRealtimeUntil = 0; // ignore les échos Realtime de nos propres écritures
let pendingReload = false;
let syncInFlight = false;
let pendingSync = false;
let authBusy = false;
let syncError = null; // message d'erreur de synchro affiché dans le badge, jamais silencieux
// Les payes ajustées et les ajustements de solde n'ont pas d'id propre
// dans l'état local : on garde la correspondance clé locale -> id Supabase.
const payOverrideIds = new Map();   // "incomeId|payDate" -> uuid
const balanceAdjIds = new Map();    // "cardId|date|amountCents" -> uuid
const pendingDeletes = [];          // { table, id } à supprimer dans Supabase

// ---------------------------------------------------------------------------
// État et données de démonstration (aucune donnée réelle)
// ---------------------------------------------------------------------------
function demoSeed() {
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const firstPay = new Date(today.getFullYear(), today.getMonth(), 3);
  return {
    household: { size: 2, person1: "Personne 1", person2: "Personne 2" },
    incomes: [
      { id: "inc-person1", owner: "person1", label: "Salaire", amountCents: 200000, firstPay: iso(firstPay) },
      { id: "inc-person2", owner: "person2", label: "Salaire", amountCents: 180000, firstPay: iso(firstPay) }
    ],
    payOverrides: [], // { incomeId, payDate: 'YYYY-MM-DD', amountCents }
    fixed: [
      { id: "fix-loyer", owner: "person1", common: true, label: "Loyer", amountCents: 150000, day: 1 },
      { id: "fix-internet", owner: "person1", common: true, label: "Internet", amountCents: 7500, day: 15 },
      { id: "fix-sport", owner: "person1", common: false, label: "Abonnement sport", amountCents: 4500, day: 5 }
    ],
    envelopes: [
      { id: "env-epicerie", owner: "person1", common: true, name: "Épicerie", color: "#c9a227", budgetCents: 60000 },
      { id: "env-sorties", owner: "person2", common: false, name: "Sorties", color: "#3498db", budgetCents: 20000 },
      { id: "env-transport", owner: "person1", common: false, name: "Transport", color: "#27ae60", budgetCents: 15000 }
    ],
    expenses: [
      { id: "exp-1", envelopeId: "env-epicerie", owner: "person1", label: "Épicerie", amountCents: 5000, date: iso(today), cardId: null }
    ],
    cards: [
      { id: "card-cibc", owner: "person1", common: true, name: "CIBC Costco", limitCents: 850000, statementDay: 9, dueDay: 30, notifyPct: 75 },
      { id: "card-perso", owner: "person1", common: false, name: "CIBC Perso", limitCents: 500000, statementDay: 15, dueDay: 5, notifyPct: 75 }
    ],
    cardTx: [
      { id: "tx-1", cardId: "card-perso", owner: "person1", type: "purchase", label: "Achat", amountCents: 50000, date: iso(today), envelopeId: null }
    ],
    balanceAdjustments: [], // { cardId, amountCents, date }
    goals: [
      { id: "goal-cartagena", name: "Cartagena", targetPerPersonCents: 150000, currentCents: 30000, targetDate: "2027-02-05" }
    ]
  };
}

let state = HAS_SUPABASE ? emptyState() : loadDemo();
function loadDemo() {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* état corrompu : on repart de la démo */ }
  return demoSeed();
}
function persist() {
  if (!HAS_SUPABASE) {
    localStorage.setItem(DEMO_KEY, JSON.stringify(state));
    return;
  }
  // En mode Supabase, Supabase est la source de vérité ; localStorage ne
  // sert que de cache hors-ligne (relecture si le chargement échoue).
  if (HOUSEHOLD_ID) {
    try { localStorage.setItem(CACHE_KEY_PREFIX + HOUSEHOLD_ID, JSON.stringify(state)); } catch { /* stockage plein */ }
  }
}
function loadCache() {
  if (!HOUSEHOLD_ID) return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY_PREFIX + HOUSEHOLD_ID);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
// État vide (foyer sans aucune donnée) — utilisé au premier login,
// jamais les données de démo : la démo ne doit pas polluer Supabase.
function emptyState(size = 2, p1 = "Personne 1", p2 = "Personne 2") {
  return {
    household: { size, person1: p1, person2: p2 },
    incomes: [], payOverrides: [], fixed: [], envelopes: [], expenses: [],
    cards: [], cardTx: [], balanceAdjustments: [], goals: []
  };
}

// ---------------------------------------------------------------------------
// Helpers : argent, dates, partage
// ---------------------------------------------------------------------------
const fmt = (cents) => new Intl.NumberFormat("fr-CA", {
  style: "currency", currency: "CAD", maximumFractionDigits: 2
}).format((cents || 0) / 100);
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
// UUID v4 : les id Supabase sont des uuid Postgres, les id démo ne le sont
// pas. En mode Supabase, toute nouvelle ligne reçoit donc un vrai uuid.
function uuidv4() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
const newId = () => (HAS_SUPABASE ? uuidv4() : uid());
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s || "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

// Jour « day » dans le mois (année, mois 0-11), reporté au dernier jour
// du mois si le mois est plus court (31 -> 30 avril, 28/29 février).
function nextDayOfMonth(year, month, day) {
  const last = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, last));
}
function monthKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function inMonth(dateStr, year, month) {
  const d = new Date(dateStr + "T12:00:00");
  return d.getFullYear() === year && d.getMonth() === month;
}
// Part d'un poste dans le budget d'une personne : 1 si perso, 0,5 si commun.
function shareFor(item, view) {
  if (view === "foyer") return 1;
  if (item.common) return 0.5;
  return item.owner === view ? 1 : 0;
}
function personName(key) {
  return key === "person1" ? state.household.person1 : state.household.person2;
}

// Payes aux deux semaines d'un revenu pour un mois donné.
function payDatesFor(income, year, month) {
  if (!income.firstPay) return [];
  const out = [];
  let d = new Date(income.firstPay + "T12:00:00");
  // Remonter assez loin pour couvrir le mois, puis avancer par 14 jours.
  while (d.getFullYear() > year || (d.getFullYear() === year && d.getMonth() > month)) {
    d = new Date(d.getTime() - 14 * 86400000);
  }
  while (d.getFullYear() < year || (d.getFullYear() === year && d.getMonth() < month)) {
    d = new Date(d.getTime() + 14 * 86400000);
  }
  while (d.getFullYear() === year && d.getMonth() === month) {
    out.push(new Date(d));
    d = new Date(d.getTime() + 14 * 86400000);
  }
  return out;
}
function payAmount(income, date) {
  const key = date.toISOString().slice(0, 10);
  const ov = state.payOverrides.find((o) => o.incomeId === income.id && o.payDate === key);
  return ov ? ov.amountCents : income.amountCents;
}

// Solde d'une carte : dernier ajustement manuel, puis achats - paiements
// postérieurs à sa date. Sans ajustement : achats - paiements, total.
function cardBalance(card) {
  const adjs = state.balanceAdjustments
    .filter((a) => a.cardId === card.id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = adjs[adjs.length - 1];
  let balance = last ? last.amountCents : 0;
  const from = last ? last.date : "0000-01-01";
  for (const tx of state.cardTx.filter((t) => t.cardId === card.id && t.date > from)) {
    balance += tx.type === "purchase" ? tx.amountCents : -tx.amountCents;
  }
  return Math.max(0, balance);
}
// Montant dû pour la période en cours (relevé) : solde au jour du relevé
// moins les paiements faits depuis. Simplifié ici : solde actuel moins
// les paiements du mois en cours — le détail par relevé est dans le README.
function cardDue(card, today = new Date()) {
  const balance = cardBalance(card);
  const stmt = nextDayOfMonth(today.getFullYear(), today.getMonth(), card.statementDay);
  const paidSinceStmt = state.cardTx
    .filter((t) => t.cardId === card.id && t.type === "payment" && new Date(t.date + "T12:00:00") >= stmt)
    .reduce((s, t) => s + t.amountCents, 0);
  return { balance, due: Math.max(0, balance - paidSinceStmt), paid: paidSinceStmt, statementDate: stmt };
}
// Part du montant dû pour une personne : 50/50 si carte commune.
function cardShare(card, view) {
  const { due } = cardDue(card);
  if (view === "foyer") return due;
  if (card.common) return Math.round(due / 2);
  return card.owner === view ? due : 0;
}

// Notifications intelligentes d'une carte (18/10/5 jours, % de la limite).
// À 18 et 10 jours : seulement s'il reste un montant à payer.
// À 5 jours : toujours — montant restant, ou confirmation « déjà payé ».
function cardNotifications(card, today = new Date()) {
  const out = [];
  const { due, balance } = cardDue(card, today);
  const dueDate = nextDayOfMonth(today.getFullYear(), today.getMonth(), card.paymentDueDay);
  if (dueDate < today) dueDate.setMonth(dueDate.getMonth() + 1);
  const daysLeft = Math.ceil((dueDate - today) / 86400000);
  const pct = card.limitCents ? Math.round((balance / card.limitCents) * 100) : 0;
  if (card.notifyPct && pct >= card.notifyPct) {
    out.push({ level: "warn", text: `${card.name} : solde à ${pct} % de la limite (${fmt(balance)} sur ${fmt(card.limitCents)}).` });
  }
  for (const milestone of [18, 10, 5]) {
    if (daysLeft === milestone || (daysLeft < milestone && daysLeft >= 0 && milestone === 5)) {
      if (due > 0) out.push({ level: "warn", text: `${card.name} : ${fmt(due)} restant à payer avant le ${dueDate.toLocaleDateString("fr-CA")}.` });
      else if (milestone === 5) out.push({ level: "ok", text: `${card.name} : le solde exigé est déjà payé pour cette période.` });
    }
  }
  if (daysLeft < 0 || (daysLeft === 0 && due > 0)) {
    out.push({ level: "danger", text: `${card.name} : date limite dépassée, ${fmt(due)} restant à payer.` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// État d'affichage
// ---------------------------------------------------------------------------
let currentTab = "budget";
let currentMonth = new Date();
currentMonth.setDate(1);
let budgetView = "foyer"; // foyer | person1 | person2
let fixedFilter = "all";
let editingFixedId = null; // dépense fixe en cours d'édition en place (V1, 25 nov 2026)
let envelopeFilter = "all";
let selectedCardId = null;
let selectedColor = GOLD;

const TABS = ["budget", "revenus", "fixes", "enveloppes", "carte"];

function showTab(tab) {
  currentTab = tab;
  $$("section.tab").forEach((s) => s.classList.toggle("active", s.dataset.tab === tab));
  $$("#bottomNav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  render();
}
function monthLabel() {
  return currentMonth.toLocaleDateString("fr-CA", { month: "long", year: "numeric" });
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------
function render() {
  const y = currentMonth.getFullYear(), m = currentMonth.getMonth();
  $("#monthLabel").textContent = monthLabel();
  $("#modeBadge").textContent = syncError
    ? syncError
    : (!HAS_SUPABASE
      ? "Mode démo — aucune donnée envoyée"
      : (currentUser ? "Connecté à Supabase" : "Connexion requise"));
  $("#authBox").textContent = !HAS_SUPABASE
    ? "Non connecté à Supabase (mode démo). Remplissez frontend/config.js pour activer la synchro."
    : (currentUser
      ? `Connecté en tant que ${currentUser.email}. Les données sont synchronisées entre les deux membres du foyer.`
      : "Connectez-vous pour synchroniser vos données.");
  const solo = state.household.size === 1;
  $("#fixedOwnerWrap").style.display = solo ? "none" : "";
  $("#envelopeOwnerWrap").style.display = solo ? "none" : "";
  $("#cardOwnerWrap").style.display = solo ? "none" : "";
  $("#budgetViews").style.display = solo ? "none" : "";
  if (solo) budgetView = "foyer";
  renderIncomes(y, m);
  renderFixed(y, m);
  renderEnvelopes(y, m);
  renderCards(y, m);
  renderBudget(y, m);
}

function renderIncomes(y, m) {
  const el = $("#incomeList");
  el.innerHTML = state.incomes.map((inc) => {
    const pays = payDatesFor(inc, y, m);
    const total = pays.reduce((s, d) => s + payAmount(inc, d), 0);
    const rows = pays.map((d) => {
      const key = d.toISOString().slice(0, 10);
      const amt = payAmount(inc, d);
      // Pas de tag « ajustée » : décision du 26 nov 2026 — la ligne montre
      // juste la date, le montant réel et le bouton Ajuster à droite.
      return `<div class="row"><span>${d.toLocaleDateString("fr-CA", { weekday: "short", day: "numeric", month: "short" })}</span>
        <span>${fmt(amt)}</span>
        <span><button class="btn secondary small" data-adjust-pay="${inc.id}|${key}">Ajuster</button></span></div>`;
    }).join("") || `<p class="muted">Aucune paye ce mois-ci.</p>`;
    return `<div class="card"><div class="row"><h4>${esc(inc.label)} — ${esc(personName(inc.owner))}</h4>
      <span class="badge">${fmt(inc.amountCents)} / paye</span></div>
      ${rows}<div class="row"><strong>Total du mois</strong><strong>${fmt(total)}</strong></div>
      ${pays.length === 3 ? '<p class="muted">Mois à 3 payes.</p>' : ""}
      <div class="actions"><button class="btn danger small" data-del-income="${inc.id}">Supprimer</button></div></div>`;
  }).join("") || `<p class="muted">Aucun revenu. Ajoutez-en un ci-dessous.</p>`;
}

function renderFixed(y, m) {
  const list = state.fixed.filter((f) =>
    fixedFilter === "all" || (fixedFilter === "common" ? f.common : f.owner === fixedFilter));
  // Édition en place (portée de la V1, 25 nov 2026) : la carte de la dépense
  // s'agrandit pour afficher le formulaire, au lieu d'aller en bas de page.
  $("#fixedList").innerHTML = list.map((f) => {
    const editing = editingFixedId === f.id;
    const editForm = editing ? `
      <form data-edit-fixed="${f.id}" style="margin-top:10px">
        <label>Libellé <input name="label" value="${esc(f.label)}" required></label>
        <label>Montant mensuel ($) <input name="amount" type="number" min="0" step="0.01" value="${(f.amountCents / 100).toFixed(2)}" required></label>
        <label>Jour du mois (1 à 31) <input name="day" type="number" min="1" max="31" value="${f.day}" required></label>
        ${state.household.size === 1 ? "" : `
        <label>Personne
          <select name="owner"><option value="person1" ${f.owner === "person1" ? "selected" : ""}>Personne 1</option><option value="person2" ${f.owner === "person2" ? "selected" : ""}>Personne 2</option></select>
        </label>`}
        <label class="inline"><input name="common" type="checkbox" ${f.common ? "checked" : ""}> Dépense commune — visible par les deux, comptée à 50 % chacun</label>
        <div class="actions"><button class="btn small" type="submit">Enregistrer</button>
        <button class="btn secondary small" type="button" data-edit-fixed="${f.id}">Fermer</button></div>
      </form>` : "";
    return `
    <div class="card ${editing ? "editing" : ""}"><div class="row"><h4>${esc(f.label)}</h4><strong>${fmt(f.amountCents)}</strong></div>
    ${editing ? `<p><span class="badge gold">En cours d'édition</span></p>` : ""}
    <p class="muted">Jour ${f.day} · ${f.common ? "Commune — 50 % chacun" : esc(personName(f.owner))}</p>
    ${f.common ? `<p class="muted">${fmt(Math.round(f.amountCents / 2))} dans le budget de chacun.</p>` : ""}
    ${editForm}
    <div class="actions">
      <button class="btn secondary small" data-edit-fixed="${f.id}">${editing ? "Fermer" : "Modifier"}</button>
      <button class="btn danger small" data-del-fixed="${f.id}">Supprimer</button>
    </div></div>`;
  }).join("") || `<p class="muted">Aucune dépense fixe pour ce filtre.</p>`;
}

function renderEnvelopes(y, m) {
  const list = state.envelopes.filter((e) =>
    envelopeFilter === "all" || (envelopeFilter === "common" ? e.common : e.owner === envelopeFilter));
  $("#envelopeList").innerHTML = list.map((e) => {
    const spent = state.expenses
      .filter((x) => x.envelopeId === e.id && inMonth(x.date, y, m))
      .reduce((s, x) => s + x.amountCents, 0);
    const remaining = e.budgetCents - spent;
    const pct = e.budgetCents ? Math.min(100, Math.round((spent / e.budgetCents) * 100)) : 0;
    return `<div class="card"><div class="row"><h4><span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${esc(e.color)}"></span> ${esc(e.name)}</h4>
      <span class="badge ${e.common ? "common" : ""}">${e.common ? "Commune" : esc(personName(e.owner))}</span></div>
      <div class="progress ${remaining < 0 ? "over" : ""}"><div style="width:${pct}%"></div></div>
      <div class="row"><span>${fmt(spent)} dépensés sur ${fmt(e.budgetCents)}</span><strong>${fmt(remaining)} restants</strong></div>
      ${e.common ? `<p class="muted">Part de chacun : ${fmt(Math.round(e.budgetCents / 2))} de budget, ${fmt(Math.round(spent / 2))} dépensés.</p>` : ""}
      <form data-add-expense="${e.id}" style="margin-top:10px">
        <label>Ajouter une dépense — ${esc(e.name)} ($)
          <input type="number" min="0.01" step="0.01" required placeholder="25">
        </label>
        <div class="actions"><button class="btn small" type="submit">Ajouter la dépense</button></div>
      </form>
      <div class="actions"><button class="btn danger small" data-del-envelope="${e.id}">Supprimer l'enveloppe</button></div></div>`;
  }).join("") || `<p class="muted">Aucune enveloppe pour ce filtre.</p>`;
}

function renderCards(y, m) {
  $("#cardCount").textContent = `(${state.cards.length}/3)`;
  if (!selectedCardId || !state.cards.some((c) => c.id === selectedCardId)) {
    selectedCardId = state.cards[0]?.id || null;
  }
  $("#cardPills").innerHTML = state.cards.map((c) => `
    <button class="pill ${c.id === selectedCardId ? "active" : ""}" data-select-card="${c.id}">
      ${esc(c.name)} · ${c.common ? "commune" : esc(personName(c.owner))} · ${fmt(cardBalance(c))}
    </button>`).join("");
  const notices = state.cards.flatMap((c) => cardNotifications(c));
  $("#cardNotices").innerHTML = notices.map((n) =>
    `<div class="notice ${n.level === "danger" ? "danger" : ""}">${esc(n.text)}</div>`).join("");
  $("#cardBadge").hidden = notices.length === 0;
  $("#cardBadge").textContent = notices.length;

  const card = state.cards.find((c) => c.id === selectedCardId);
  if (!card) { $("#cardDetail").innerHTML = `<p class="muted">Aucune carte. Ajoutez-en une (max 3).</p>`; return; }
  const { balance, due } = cardDue(card);
  const pct = card.limitCents ? Math.round((balance / card.limitCents) * 100) : 0;
  const dueDate = nextDayOfMonth(new Date().getFullYear(), new Date().getMonth(), card.paymentDueDay);
  const stmtDate = nextDayOfMonth(new Date().getFullYear(), new Date().getMonth(), card.statementDay);
  const txs = state.cardTx.filter((t) => t.cardId === card.id).slice(-8).reverse();
  $("#cardDetail").innerHTML = `
    <div class="card gold">
      <h4>${esc(card.name)}</h4>
      <div class="amount">${fmt(balance)}</div>
      <p class="muted">solde actuel à rembourser</p>
      <div class="progress ${pct >= 90 ? "over" : ""}"><div style="width:${Math.min(100, pct)}%"></div></div>
      <p class="muted">Limite ${fmt(card.limitCents)} · utilisée à ${pct} % · disponible ${fmt(card.limitCents - balance)}</p>
      <p>Prochain relevé : <strong>${stmtDate.toLocaleDateString("fr-CA")}</strong> · Paiement avant le : <strong>${dueDate.toLocaleDateString("fr-CA")}</strong></p>
      <p>Montant dû : <strong>${fmt(due)}</strong>${card.common ? ` — part de chacun (50/50) : ${fmt(Math.round(due / 2))}` : ""}</p>
      <form data-adjust-balance="${card.id}">
        <label>Ajuster le solde manuellement ($)<input type="number" min="0" step="0.01" value="${(balance / 100).toFixed(2)}" required></label>
        <div class="actions"><button class="btn secondary small" type="submit">Ajuster le solde</button></div>
      </form>
      <form data-card-tx="${card.id}" style="margin-top:12px">
        <label>Nouvel achat ou paiement
          <select name="type"><option value="purchase">Achat</option><option value="payment">Paiement</option></select>
        </label>
        <label>Montant ($)<input name="amount" type="number" min="0.01" step="0.01" required></label>
        <label>Libellé<input name="label" placeholder="Achat"></label>
        <div class="actions"><button class="btn small" type="submit">Enregistrer</button></div>
      </form>
      <h4 style="margin-top:14px">Dernières transactions</h4>
      ${txs.map((t) => `<div class="row"><span>${esc(t.label)} — ${new Date(t.date + "T12:00:00").toLocaleDateString("fr-CA")}</span><span>${t.type === "purchase" ? "+" : "−"}${fmt(t.amountCents)}</span></div>`).join("") || '<p class="muted">Aucune transaction.</p>'}
      <div class="actions"><button class="btn danger small" data-del-card="${card.id}">Supprimer la carte</button></div>
    </div>`;
}

function renderBudget(y, m) {
  const view = budgetView;
  const incomes = state.incomes.filter((i) => view === "foyer" || i.owner === view);
  const incomeTotal = incomes.reduce((s, inc) =>
    s + payDatesFor(inc, y, m).reduce((a, d) => a + payAmount(inc, d), 0), 0);
  const fixedTotal = state.fixed.reduce((s, f) => s + Math.round(f.amountCents * shareFor(f, view)), 0);
  const envBudget = state.envelopes.reduce((s, e) => s + Math.round(e.budgetCents * shareFor(e, view)), 0);
  const envSpent = state.expenses
    .filter((x) => inMonth(x.date, y, m))
    .reduce((s, x) => {
      const env = state.envelopes.find((e) => e.id === x.envelopeId);
      return s + Math.round(x.amountCents * (env ? shareFor(env, view) : (view === "foyer" || x.owner === view ? 1 : 0)));
    }, 0);
  const cardDueTotal = state.cards.reduce((s, c) => s + cardShare(c, view), 0);
  const restePrevu = incomeTotal - fixedTotal - envBudget;
  const resteReel = incomeTotal - fixedTotal - envSpent - cardDueTotal;
  const who = view === "foyer" ? "le foyer" : personName(view);

  $("#budgetSummary").innerHTML = `
    <div class="card gold"><p class="muted">Reste à vivre prévu — ${esc(who)}</p>
      <div class="amount">${fmt(restePrevu)}</div>
      <p class="muted">Reste à vivre réel : <strong>${fmt(resteReel)}</strong></p>
      <div class="row"><span>Revenus du mois</span><strong>${fmt(incomeTotal)}</strong></div>
      <div class="row"><span>Dépenses fixes</span><span>−${fmt(fixedTotal)}</span></div>
      <div class="row"><span>Enveloppes (budget)</span><span>−${fmt(envBudget)}</span></div>
      <div class="row"><span>Cartes (montant dû)</span><span>−${fmt(cardDueTotal)}</span></div>
      ${view !== "foyer" ? `<p class="muted">Les postes communs sont comptés à 50 % dans ce budget, l'autre moitié est dans le budget de l'autre personne.</p>` : ""}
    </div>`;

  $("#forecastTable").innerHTML = `
    <table class="forecast"><thead><tr><th>Poste</th><th>Prévu</th><th>Réel</th></tr></thead><tbody>
      <tr><td>Revenus</td><td>${fmt(incomeTotal)}</td><td>${fmt(incomeTotal)}</td></tr>
      <tr><td>Dépenses fixes</td><td>${fmt(fixedTotal)}</td><td>${fmt(fixedTotal)}</td></tr>
      <tr><td>Enveloppes</td><td>${fmt(envBudget)}</td><td>${fmt(envSpent)}</td></tr>
      <tr><td>Cartes (dû)</td><td>${fmt(cardDueTotal)}</td><td>${fmt(cardDueTotal)}</td></tr>
      <tr class="total"><td>Reste à vivre</td><td>${fmt(restePrevu)}</td><td>${fmt(resteReel)}</td></tr>
    </tbody></table>`;

  drawPie($("#chartPoles"), [
    { label: "Fixes", value: fixedTotal, color: "#c9a227" },
    { label: "Enveloppes", value: envSpent, color: "#3498db" },
    { label: "Cartes", value: cardDueTotal, color: "#e07a3f" }
  ], $("#legendPoles"));
  const person1Spent = totalSpentFor("person1", y, m);
  const person2Spent = totalSpentFor("person2", y, m);
  drawPie($("#chartPersonnes"), [
    { label: personName("person1"), value: person1Spent, color: "#c9a227" },
    { label: personName("person2"), value: person2Spent, color: "#3498db" }
  ], $("#legendPersonnes"));

  $("#cardShares").innerHTML = `<h4>Cartes — qui paie quoi</h4>` + state.cards.map((c) => {
    const { due } = cardDue(c);
    return `<div class="row"><span>${esc(c.name)}${c.common ? " (commune)" : ""}</span>
      <span>${c.common ? `${fmt(Math.round(due / 2))} pour ${esc(personName("person1"))} et ${fmt(Math.round(due / 2))} pour ${esc(personName("person2"))}` : `${fmt(due)} pour ${esc(personName(c.owner))}`}</span></div>`;
  }).join("");

  const goal = state.goals[0];
  if (goal) {
    const totalTarget = goal.targetPerPersonCents * state.household.size;
    const pctGoal = totalTarget ? Math.min(100, Math.round((goal.currentCents / totalTarget) * 100)) : 0;
    $("#goalCartagena").innerHTML = `
      <div class="row"><span><strong>${esc(goal.name)}</strong> — départ ${new Date(goal.targetDate + "T12:00:00").toLocaleDateString("fr-CA")}</span>
      <span>${fmt(goal.currentCents)} / ${fmt(totalTarget)}</span></div>
      <div class="progress"><div style="width:${pctGoal}%"></div></div>
      <p class="muted">${pctGoal} % atteint · objectif ${fmt(goal.targetPerPersonCents)} par personne.</p>
      <form data-goal-add="${goal.id}"><label>Ajouter à l'épargne ($)<input type="number" min="0" step="0.01" required></label>
      <div class="actions"><button class="btn small" type="submit">Ajouter</button></div></form>`;
  }
}
function totalSpentFor(owner, y, m) {
  let s = 0;
  for (const f of state.fixed) if (inMonth(`${y}-${String(m + 1).padStart(2, "0")}-01`, y, m)) {
    s += Math.round(f.amountCents * (f.common ? 0.5 : (f.owner === owner ? 1 : 0)));
  }
  for (const x of state.expenses.filter((e) => inMonth(e.date, y, m))) {
    const env = state.envelopes.find((e) => e.id === x.envelopeId);
    s += Math.round(x.amountCents * (env?.common ? 0.5 : (x.owner === owner ? 1 : 0)));
  }
  return s;
}
function drawPie(canvas, slices, legendEl) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return; // contexte indisponible (ne devrait pas arriver au navigateur)
  const total = slices.reduce((s, x) => s + x.value, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!total) {
    ctx.fillStyle = "#b8ab84"; ctx.font = "16px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("Aucune dépense ce mois-ci", canvas.width / 2, canvas.height / 2);
    legendEl.innerHTML = "";
    return;
  }
  let start = -Math.PI / 2;
  const cx = canvas.width / 2, cy = canvas.height / 2, r = 105;
  for (const s of slices) {
    const angle = (s.value / total) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, start, start + angle); ctx.closePath();
    ctx.fillStyle = s.color; ctx.fill();
    start += angle;
  }
  legendEl.innerHTML = slices.map((s) =>
    `<div><span style="background:${s.color}"></span>${esc(s.label)} — ${fmt(s.value)} (${Math.round((s.value / total) * 100)} %)</div>`).join("");
}

// ---------------------------------------------------------------------------
// Événements
// ---------------------------------------------------------------------------
function initPalette() {
  $("#colorPalette").innerHTML = ENVELOPE_COLORS.map((c) =>
    `<button type="button" data-color="${c}" style="background:${c}" class="${c === selectedColor ? "selected" : ""}" aria-label="Couleur ${c}"></button>`).join("");
  $$("#colorPalette button").forEach((b) => b.addEventListener("click", () => {
    selectedColor = b.dataset.color;
    $("#envelopeColorCustom").value = selectedColor;
    initPalette();
  }));
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-tab], [data-adjust-pay], [data-del-income], [data-del-fixed], [data-edit-fixed], [data-del-envelope], [data-del-card], [data-select-card], [data-filter], [data-view]");
  if (!t) return;
  if (t.dataset.tab) showTab(t.dataset.tab);
  if (t.dataset.view) { budgetView = t.dataset.view; $$("#budgetViews .pill").forEach((p) => p.classList.toggle("active", p === t)); render(); }
  if (t.dataset.filter) {
    const group = t.parentElement;
    group.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === t));
    if (group.id === "fixedFilter") { fixedFilter = t.dataset.filter; editingFixedId = null; } else envelopeFilter = t.dataset.filter;
    render();
  }
  if (t.dataset.editFixed) {
    editingFixedId = editingFixedId === t.dataset.editFixed ? null : t.dataset.editFixed;
    render();
  }
  if (t.dataset.selectCard) { selectedCardId = t.dataset.selectCard; render(); }
  if (t.dataset.adjustPay) {
    const [incomeId, payDate] = t.dataset.adjustPay.split("|");
    const inc = state.incomes.find((i) => i.id === incomeId);
    const current = payAmount(inc, new Date(payDate + "T12:00:00"));
    const val = prompt(`Montant réel de la paye du ${payDate} (salaire par défaut : ${fmt(inc.amountCents)}) :`, (current / 100).toFixed(2));
    if (val === null) return;
    const cents = Math.round(parseFloat(val) * 100);
    if (Number.isNaN(cents) || cents < 0) return;
    const existing = state.payOverrides.find((o) => o.incomeId === incomeId && o.payDate === payDate);
    if (existing) existing.amountCents = cents;
    else {
      const ov = { id: newId(), incomeId, payDate, amountCents: cents };
      state.payOverrides.push(ov);
      payOverrideIds.set(`${incomeId}|${payDate}`, ov.id);
    }
    await syncOut("pay_overrides"); persist(); render();
  }
  if (t.dataset.delIncome) {
    const delId = t.dataset.delIncome;
    queueDelete("incomes", delId);
    for (const o of state.payOverrides.filter((o) => o.incomeId === delId)) {
      queueDelete("pay_overrides", payOverrideIds.get(`${o.incomeId}|${o.payDate}`) || o.id);
    }
    state.incomes = state.incomes.filter((i) => i.id !== delId);
    state.payOverrides = state.payOverrides.filter((o) => o.incomeId !== delId);
    await syncOut("incomes"); persist(); render();
  }
  if (t.dataset.delFixed) {
    if (editingFixedId === t.dataset.delFixed) editingFixedId = null;
    queueDelete("fixed_expenses", t.dataset.delFixed);
    state.fixed = state.fixed.filter((f) => f.id !== t.dataset.delFixed);
    await syncOut("fixed_expenses"); persist(); render();
  }
  if (t.dataset.delEnvelope) {
    queueDelete("envelopes", t.dataset.delEnvelope);
    state.envelopes = state.envelopes.filter((x) => x.id !== t.dataset.delEnvelope);
    await syncOut("envelopes"); persist(); render();
  }
  if (t.dataset.delCard) {
    if (!confirm("Supprimer cette carte et ses transactions ?")) return;
    const delCardId = t.dataset.delCard;
    queueDelete("credit_cards", delCardId);
    for (const tx of state.cardTx.filter((x) => x.cardId === delCardId)) queueDelete("card_transactions", tx.id);
    for (const a of state.balanceAdjustments.filter((x) => x.cardId === delCardId)) {
      queueDelete("balance_adjustments", balanceAdjIds.get(`${a.cardId}|${a.date}|${a.amountCents}`) || a.id);
    }
    state.cards = state.cards.filter((c) => c.id !== delCardId);
    state.cardTx = state.cardTx.filter((x) => x.cardId !== delCardId);
    selectedCardId = null; await syncOut("credit_cards"); persist(); render();
  }
});

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const money = (input) => Math.round(parseFloat(input.value || "0") * 100);
  if (form.dataset.editFixed) {
    const f = state.fixed.find((x) => x.id === form.dataset.editFixed);
    if (f) {
      f.label = form.querySelector('[name="label"]').value;
      f.amountCents = money(form.querySelector('[name="amount"]'));
      f.day = Math.min(31, Math.max(1, parseInt(form.querySelector('[name="day"]').value, 10) || 1));
      const ownerSel = form.querySelector('[name="owner"]');
      if (ownerSel) f.owner = ownerSel.value;
      f.common = form.querySelector('[name="common"]').checked;
      editingFixedId = null;
    }
  }
  if (form.id === "incomeForm") {
    state.incomes.push({ id: newId(), owner: $("#incomeOwner").value, label: $("#incomeLabel").value, amountCents: money($("#incomeAmount")), firstPay: $("#incomeFirstPay").value || null });
    form.reset(); $("#incomeLabel").value = "Salaire";
  }
  if (form.id === "fixedForm") {
    state.fixed.push({ id: newId(), owner: state.household.size === 1 ? "person1" : $("#fixedOwner").value, common: $("#fixedCommon").checked, label: $("#fixedLabel").value, amountCents: money($("#fixedAmount")), day: parseInt($("#fixedDay").value, 10) });
    form.reset(); $("#fixedDay").value = 1;
  }
  if (form.id === "envelopeForm") {
    state.envelopes.push({ id: newId(), owner: state.household.size === 1 ? "person1" : $("#envelopeOwner").value, common: $("#envelopeCommon").checked, name: $("#envelopeName").value, color: $("#envelopeColorCustom").value || selectedColor, budgetCents: money($("#envelopeBudget")) });
    form.reset(); selectedColor = GOLD; initPalette();
  }
  if (form.id === "cardForm") {
    if (state.cards.length >= 3) { alert("Maximum de 3 cartes de crédit atteint."); return; }
    state.cards.push({ id: newId(), owner: state.household.size === 1 ? "person1" : $("#cardOwner").value, common: $("#cardCommon").checked, name: $("#cardName").value, limitCents: money($("#cardLimit")), statementDay: parseInt($("#cardStatementDay").value, 10), dueDay: parseInt($("#cardDueDay").value, 10), notifyPct: parseInt($("#cardNotifyPct").value, 10) || null });
    form.reset();
  }
  if (form.id === "settingsForm") {
    state.household.size = parseInt($("#householdSize").value, 10);
    state.household.person1 = $("#person1Name").value || "Personne 1";
    state.household.person2 = $("#person2Name").value || "Personne 2";
  }
  if (form.dataset.addExpense) {
    const env = state.envelopes.find((x) => x.id === form.dataset.addExpense);
    const amount = money(form.querySelector("input"));
    state.expenses.push({ id: newId(), envelopeId: env.id, owner: env.owner, label: env.name, amountCents: amount, date: new Date().toISOString().slice(0, 10), cardId: null });
  }
  if (form.dataset.adjustBalance) {
    const cardId = form.dataset.adjustBalance;
    const amount = money(form.querySelector("input"));
    const adj = { id: newId(), cardId, amountCents: amount, date: new Date().toISOString().slice(0, 10) };
    state.balanceAdjustments.push(adj);
    balanceAdjIds.set(`${adj.cardId}|${adj.date}|${adj.amountCents}`, adj.id);
  }
  if (form.dataset.cardTx) {
    const cardId = form.dataset.cardTx;
    const card = state.cards.find((c) => c.id === cardId);
    state.cardTx.push({ id: newId(), cardId, owner: card.owner, type: form.querySelector('[name="type"]').value, label: form.querySelector('[name="label"]').value || "Transaction", amountCents: money(form.querySelector('[name="amount"]')), date: new Date().toISOString().slice(0, 10), envelopeId: null });
  }
  if (form.dataset.goalAdd) {
    const goal = state.goals.find((g) => g.id === form.dataset.goalAdd);
    if (goal) goal.currentCents += money(form.querySelector("input"));
  }
  await syncOut(); persist(); render();
});

// Export / import JSON (filet de sécurité, et future migration Synology)
$("#exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `budget-a-deux-${monthKey(currentMonth)}.json`;
  a.click();
});
$("#importBtn").addEventListener("click", () => $("#importFile").click());
$("#importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data.incomes || !data.envelopes) throw new Error("Fichier invalide");
    state = data; await syncOut(); persist(); render();
  } catch { alert("Fichier JSON invalide pour Budget à deux."); }
});
$("#resetDemoBtn").addEventListener("click", () => {
  if (HAS_SUPABASE && currentUser) {
    alert("En mode connecté, les données sont dans Supabase : la réinitialisation de la démo ne s'applique pas.");
    return;
  }
  if (!confirm("Réinitialiser les données de démo ?")) return;
  localStorage.removeItem(DEMO_KEY);
  state = demoSeed(); render();
});

// Navigation par mois
$("#prevMonth").addEventListener("click", () => { currentMonth.setMonth(currentMonth.getMonth() - 1); render(); });
$("#nextMonth").addEventListener("click", () => { currentMonth.setMonth(currentMonth.getMonth() + 1); render(); });

// Glissement entre onglets (seuil 60 px, horizontal dominant, champs exclus)
(() => {
  const zone = $("#swipeZone");
  let startX = 0, startY = 0;
  zone.addEventListener("touchstart", (e) => {
    if (e.target.closest("input, select, textarea, button")) return;
    startX = e.touches[0].clientX; startY = e.touches[0].clientY;
  }, { passive: true });
  zone.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const i = TABS.indexOf(currentTab);
    const next = dx < 0 ? Math.min(TABS.length - 1, i + 1) : Math.max(0, i - 1);
    if (next !== i) showTab(TABS[next]);
  }, { passive: true });
})();

// ---------------------------------------------------------------------------
// Supabase : authentification, foyer, synchronisation, Realtime
// ---------------------------------------------------------------------------
// Principe : en mode Supabase, Supabase est la source de vérité.
//   * Écran de connexion (email / mot de passe) tant qu'il n'y a pas
//     de session ; la session persiste via le SDK (localStorage).
//   * Au premier login, le foyer de l'utilisateur est retrouvé via
//     household_members ; sinon un foyer est créé (foyer + membre
//     person1 + réglages), puis utilisé comme foyer courant.
//   * Chaque écriture locale est répercutée (upsert) vers la table
//     correspondante ; les suppressions passent par pendingDeletes.
//   * Un abonnement Realtime recharge la table modifiée quand l'autre
//     membre écrit, sauf pendant nos propres écritures (écho ignoré
//     2 s) et tant qu'un formulaire est ouvert (rechargement différé).
//   * Conflits : dernière écriture gagne (updated_at est mis à jour
//     par le trigger set_updated_at() côté base à chaque UPDATE).
//   * localStorage ne sert plus que de cache hors-ligne (persist()).
// ---------------------------------------------------------------------------

function queueDelete(table, id) {
  if (id) pendingDeletes.push({ table, id });
}

// Les id Supabase sont des uuid : si un id local ne l'est pas (données
// de démo, import JSON), on lui attribue un uuid et on réécrit les
// références (payes, enveloppes, cartes) en conséquence.
function normalizeIds() {
  const remap = new Map();
  const fix = (arr) => {
    for (const item of arr) {
      if (item && item.id && !isUuid(item.id)) {
        const fresh = uuidv4();
        remap.set(item.id, fresh);
        item.id = fresh;
      }
    }
  };
  fix(state.incomes); fix(state.fixed); fix(state.envelopes);
  fix(state.cards); fix(state.expenses); fix(state.cardTx); fix(state.goals);
  if (!remap.size) return;
  const rw = (v) => (v && remap.get(v)) || v;
  for (const o of state.payOverrides) o.incomeId = rw(o.incomeId);
  for (const x of state.expenses) { x.envelopeId = rw(x.envelopeId); x.cardId = rw(x.cardId); }
  for (const t of state.cardTx) { t.cardId = rw(t.cardId); t.envelopeId = rw(t.envelopeId); }
  for (const a of state.balanceAdjustments) a.cardId = rw(a.cardId);
}

// --- Mapping état local <-> lignes Supabase (montants en cents) ---
const toIncomeRow = (i) => ({ id: i.id, household_id: HOUSEHOLD_ID, owner_key: i.owner, label: i.label, amount_cents: i.amountCents, first_pay_date: i.firstPay || null });
const toPayOverrideRow = (o) => ({ id: payOverrideIds.get(`${o.incomeId}|${o.payDate}`) || o.id || uuidv4(), household_id: HOUSEHOLD_ID, income_id: o.incomeId, pay_date: o.payDate, amount_cents: o.amountCents });
const toFixedRow = (f) => ({ id: f.id, household_id: HOUSEHOLD_ID, owner_key: f.owner, is_common: !!f.common, label: f.label, amount_cents: f.amountCents, day_of_month: f.day });
const toEnvelopeRow = (e) => ({ id: e.id, household_id: HOUSEHOLD_ID, owner_key: e.owner, is_common: !!e.common, name: e.name, color: e.color, budget_cents: e.budgetCents });
const toCardRow = (c) => ({ id: c.id, household_id: HOUSEHOLD_ID, owner_key: c.owner, is_common: !!c.common, name: c.name, limit_cents: c.limitCents, statement_day: c.statementDay, payment_due_day: c.dueDay, notify_enabled: true, notify_days: [18, 10, 5], notify_pct: c.notifyPct ?? null });
const toExpenseRow = (x) => ({ id: x.id, household_id: HOUSEHOLD_ID, envelope_id: x.envelopeId || null, owner_key: x.owner, label: x.label, amount_cents: x.amountCents, expense_date: x.date, card_id: x.cardId || null });
const toCardTxRow = (t) => ({ id: t.id, household_id: HOUSEHOLD_ID, card_id: t.cardId, owner_key: t.owner, type: t.type, label: t.label, amount_cents: t.amountCents, transaction_date: t.date, envelope_id: t.envelopeId || null });
const toBalanceAdjRow = (a) => ({ id: balanceAdjIds.get(`${a.cardId}|${a.date}|${a.amountCents}`) || a.id || uuidv4(), household_id: HOUSEHOLD_ID, card_id: a.cardId, amount_cents: a.amountCents, adjustment_date: a.date });
const toGoalRow = (g) => ({ id: g.id, household_id: HOUSEHOLD_ID, name: g.name, target_cents_per_person: g.targetPerPersonCents, current_cents: g.currentCents, target_date: g.targetDate || null });

const fromIncomeRow = (r) => ({ id: r.id, owner: r.owner_key, label: r.label, amountCents: r.amount_cents, firstPay: r.first_pay_date });
const fromPayOverrideRow = (r) => {
  payOverrideIds.set(`${r.income_id}|${r.pay_date}`, r.id);
  return { id: r.id, incomeId: r.income_id, payDate: r.pay_date, amountCents: r.amount_cents };
};
const fromFixedRow = (r) => ({ id: r.id, owner: r.owner_key, common: !!r.is_common, label: r.label, amountCents: r.amount_cents, day: r.day_of_month });
const fromEnvelopeRow = (r) => ({ id: r.id, owner: r.owner_key, common: !!r.is_common, name: r.name, color: r.color, budgetCents: r.budget_cents });
const fromCardRow = (r) => ({ id: r.id, owner: r.owner_key, common: !!r.is_common, name: r.name, limitCents: r.limit_cents, statementDay: r.statement_day, dueDay: r.payment_due_day, notifyPct: r.notify_pct ?? null });
const fromExpenseRow = (r) => ({ id: r.id, envelopeId: r.envelope_id, owner: r.owner_key, label: r.label, amountCents: r.amount_cents, date: r.expense_date, cardId: r.card_id });
const fromCardTxRow = (r) => ({ id: r.id, cardId: r.card_id, owner: r.owner_key, type: r.type, label: r.label, amountCents: r.amount_cents, date: r.transaction_date, envelopeId: r.envelope_id });
const fromBalanceAdjRow = (r) => {
  balanceAdjIds.set(`${r.card_id}|${r.adjustment_date}|${r.amount_cents}`, r.id);
  return { id: r.id, cardId: r.card_id, amountCents: r.amount_cents, date: r.adjustment_date };
};
const fromGoalRow = (r) => ({ id: r.id, name: r.name, targetPerPersonCents: r.target_cents_per_person, currentCents: r.current_cents, targetDate: r.target_date });

async function syncSettings() {
  if (!HOUSEHOLD_ID) return;
  const row = {
    household_id: HOUSEHOLD_ID,
    person1_name: state.household.person1 || "Personne 1",
    person2_name: state.household.person2 || "Personne 2",
  };
  let error = null;
  if (settingsRowId) {
    ({ error } = await supabase.from("settings").update(row).eq("id", settingsRowId));
  } else {
    const { data, error: e2 } = await supabase.from("settings")
      .insert({ ...row, id: uuidv4() }).select("id").single();
    error = e2;
    if (!error && data) settingsRowId = data.id;
  }
  if (error) console.error("[Budget à deux] sync settings :", error.message);
  const { error: e3 } = await supabase.from("households")
    .update({ household_size: state.household.size }).eq("id", HOUSEHOLD_ID);
  if (e3) console.error("[Budget à deux] sync households :", e3.message);
}

async function syncOut(table) {
  if (!HAS_SUPABASE || !supabase || !HOUSEHOLD_ID || !currentUser) return;
  if (syncInFlight) { pendingSync = true; return; }
  syncInFlight = true;
  try {
    normalizeIds();
    // Suppressions d'abord (la ligne locale n'existe déjà plus).
    while (pendingDeletes.length) {
      const d = pendingDeletes.shift();
      const { error } = await supabase.from(d.table).delete().eq("id", d.id);
      if (error) console.error("[Budget à deux] sync delete", d.table, error.message);
    }
    const now = new Date().toISOString();
    const upsert = async (tbl, rows) => {
      if (!rows.length) return;
      const { error } = await supabase.from(tbl)
        .upsert(rows.map((r) => ({ ...r, updated_at: now })), { onConflict: "id" });
      if (error) console.error("[Budget à deux] sync", tbl, ":", error.message);
    };
    const all = !table;
    if (all || table === "incomes") await upsert("incomes", state.incomes.map(toIncomeRow));
    if (all || table === "pay_overrides") await upsert("pay_overrides", state.payOverrides.map(toPayOverrideRow));
    if (all || table === "fixed_expenses") await upsert("fixed_expenses", state.fixed.map(toFixedRow));
    if (all || table === "envelopes") await upsert("envelopes", state.envelopes.map(toEnvelopeRow));
    if (all || table === "credit_cards") await upsert("credit_cards", state.cards.map(toCardRow));
    if (all || table === "expenses") await upsert("expenses", state.expenses.map(toExpenseRow));
    if (all || table === "card_transactions") await upsert("card_transactions", state.cardTx.map(toCardTxRow));
    if (all || table === "balance_adjustments") await upsert("balance_adjustments", state.balanceAdjustments.map(toBalanceAdjRow));
    if (all || table === "savings_goals") await upsert("savings_goals", state.goals.map(toGoalRow));
    if (all || table === "settings") await syncSettings();
    persist(); // cache hors-ligne
    suppressRealtimeUntil = Date.now() + 2000; // ignore l'écho de nos écritures
  } finally {
    syncInFlight = false;
    if (pendingSync) { pendingSync = false; syncOut(); }
  }
}

function applyTableRows(table, rows) {
  switch (table) {
    case "incomes": state.incomes = rows.map(fromIncomeRow); break;
    case "pay_overrides": state.payOverrides = rows.map(fromPayOverrideRow); break;
    case "fixed_expenses": state.fixed = rows.map(fromFixedRow); break;
    case "envelopes": state.envelopes = rows.map(fromEnvelopeRow); break;
    case "expenses": state.expenses = rows.map(fromExpenseRow); break;
    case "credit_cards": state.cards = rows.map(fromCardRow); break;
    case "card_transactions": state.cardTx = rows.map(fromCardTxRow); break;
    case "balance_adjustments": state.balanceAdjustments = rows.map(fromBalanceAdjRow); break;
    case "savings_goals": state.goals = rows.map(fromGoalRow); break;
  }
}

async function reloadTable(table) {
  if (!HOUSEHOLD_ID || !supabase) return;
  if (table === "settings") {
    const { data: s } = await supabase.from("settings").select("*").eq("household_id", HOUSEHOLD_ID).maybeSingle();
    if (s) {
      settingsRowId = s.id;
      state.household.person1 = s.person1_name || "Personne 1";
      state.household.person2 = s.person2_name || "Personne 2";
    }
    const { data: hh } = await supabase.from("households").select("household_size").eq("id", HOUSEHOLD_ID).maybeSingle();
    if (hh) state.household.size = hh.household_size;
    syncSettingsInputs();
    persist(); render();
    return;
  }
  const { data, error } = await supabase.from(table).select("*").eq("household_id", HOUSEHOLD_ID);
  if (error) { console.error("[Budget à deux] reload", table, ":", error.message); return; }
  applyTableRows(table, data || []);
  persist(); render();
}

function formOpen() {
  return editingFixedId !== null
    || !!document.activeElement?.closest?.("form")
    || ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName || "");
}

async function handleRemoteChange(table) {
  if (Date.now() < suppressRealtimeUntil) return; // notre propre écriture
  if (formOpen()) {
    // Ne pas écraser une saisie en cours : on diffère le rechargement
    // tant qu'un formulaire est ouvert.
    if (!pendingReload) {
      pendingReload = true;
      const tryReload = () => {
        if (formOpen()) { setTimeout(tryReload, 3000); return; }
        pendingReload = false;
        reloadTable(table);
      };
      setTimeout(tryReload, 3000);
    }
    return;
  }
  await reloadTable(table);
}

function subscribeRealtime() {
  if (!supabase || !HOUSEHOLD_ID) return;
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  const tables = ["incomes", "pay_overrides", "fixed_expenses", "envelopes", "expenses", "credit_cards", "card_transactions", "balance_adjustments", "savings_goals", "settings"];
  const ch = supabase.channel(`budget-${HOUSEHOLD_ID}`);
  for (const t of tables) {
    ch.on("postgres_changes",
      { event: "*", schema: "public", table: t, filter: `household_id=eq.${HOUSEHOLD_ID}` },
      () => handleRemoteChange(t));
  }
  ch.subscribe();
  realtimeChannel = ch;
}

// Retrouve le foyer de l'utilisateur, ou en crée un (foyer + membre
// person1 + réglages) au premier login.
async function bootstrapHousehold(user) {
  const { data: members, error } = await supabase.from("household_members")
    .select("household_id, owner_key").eq("user_id", user.id).limit(1);
  if (error) { console.error("[Budget à deux] foyer :", error.message); return false; }
  if (members?.length) {
    HOUSEHOLD_ID = members[0].household_id;
    myOwnerKey = members[0].owner_key || "person1";
    return true;
  }
  // L'id du foyer est généré côté client et l'insertion se fait SANS
  // .select() : la politique RLS de lecture sur households n'autorise
  // que les membres du foyer, et l'utilisateur ne devient membre qu'à
  // l'étape suivante. Un insert().select().single() ne renverrait donc
  // aucune ligne et le bootstrap échouait en silence, en laissant
  // l'app afficher les données de démo.
  const newHouseholdId = uuidv4();
  const { error: e1 } = await supabase.from("households")
    .insert({ id: newHouseholdId, name: "Notre foyer", household_size: 2, created_by: user.id });
  if (e1) { console.error("[Budget à deux] création foyer :", e1.message); return false; }
  HOUSEHOLD_ID = newHouseholdId;
  myOwnerKey = "person1";
  const { error: e2 } = await supabase.from("household_members").insert({
    household_id: HOUSEHOLD_ID, user_id: user.id, owner_key: "person1", display_name: "Personne 1",
  });
  if (e2) { console.error("[Budget à deux] création membre :", e2.message); return false; }
  const { error: e3 } = await supabase.from("settings").insert({
    household_id: HOUSEHOLD_ID, person1_name: "Personne 1", person2_name: "Personne 2",
  });
  if (e3) console.error("[Budget à deux] création réglages :", e3.message);
  return true;
}

async function loadFromSupabase() {
  if (!HAS_SUPABASE || !supabase) return false;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  currentUser = user;
  if (!await bootstrapHousehold(user)) return false;
  try {
    const [hhRes, setRes] = await Promise.all([
      supabase.from("households").select("household_size").eq("id", HOUSEHOLD_ID).maybeSingle(),
      supabase.from("settings").select("*").eq("household_id", HOUSEHOLD_ID).maybeSingle(),
    ]);
    const size = hhRes.data?.household_size || 2;
    let p1 = "Personne 1", p2 = "Personne 2";
    if (setRes.data) {
      settingsRowId = setRes.data.id;
      p1 = setRes.data.person1_name || p1;
      p2 = setRes.data.person2_name || p2;
    } else {
      await syncSettings(); // crée la ligne de réglages si absente
    }
    const tables = ["incomes", "pay_overrides", "fixed_expenses", "envelopes", "expenses", "credit_cards", "card_transactions", "balance_adjustments", "savings_goals"];
    const results = await Promise.all(tables.map((t) =>
      supabase.from(t).select("*").eq("household_id", HOUSEHOLD_ID)));
    const failed = results.find((r) => r.error);
    if (failed?.error) { console.error("[Budget à deux] chargement :", failed.error.message); return false; }
    const next = emptyState(size, p1, p2);
    tables.forEach((t, i) => {
      const rows = results[i].data || [];
      switch (t) {
        case "incomes": next.incomes = rows.map(fromIncomeRow); break;
        case "pay_overrides": next.payOverrides = rows.map(fromPayOverrideRow); break;
        case "fixed_expenses": next.fixed = rows.map(fromFixedRow); break;
        case "envelopes": next.envelopes = rows.map(fromEnvelopeRow); break;
        case "expenses": next.expenses = rows.map(fromExpenseRow); break;
        case "credit_cards": next.cards = rows.map(fromCardRow); break;
        case "card_transactions": next.cardTx = rows.map(fromCardTxRow); break;
        case "balance_adjustments": next.balanceAdjustments = rows.map(fromBalanceAdjRow); break;
        case "savings_goals": next.goals = rows.map(fromGoalRow); break;
      }
    });
    state = next;
    persist();
    subscribeRealtime();
    return true;
  } catch (err) {
    console.error("[Budget à deux] chargement :", err);
    return false;
  }
}

// --- Écran de connexion ---
function showLogin(message) {
  $("#modeBadge").textContent = HAS_SUPABASE ? "Connexion requise" : "Mode démo — aucune donnée envoyée";
  $("#loginScreen").hidden = false;
  $("#swipeZone").hidden = true;
  $("#bottomNav").hidden = true;
  $("#appFooter").hidden = true;
  $("#monthNav").hidden = true;
  $("#headerHint").hidden = true;
  $("#signOutBtn").hidden = true;
  $("#userEmailLabel").hidden = true;
  if (message) {
    const el = $("#loginError");
    el.textContent = message;
    el.hidden = false;
  }
}
function showApp() {
  $("#loginScreen").hidden = true;
  $("#swipeZone").hidden = false;
  $("#bottomNav").hidden = false;
  $("#appFooter").hidden = false;
  $("#monthNav").hidden = false;
  $("#headerHint").hidden = false;
  $("#signOutBtn").hidden = !currentUser;
  $("#userEmailLabel").hidden = !currentUser;
  if (currentUser) $("#userEmailLabel").textContent = currentUser.email || "";
}
function syncSettingsInputs() {
  $("#householdSize").value = String(state.household.size);
  $("#person1Name").value = state.household.person1;
  $("#person2Name").value = state.household.person2;
}
function loginErrorMessage(error) {
  const msg = (error?.message || "").toLowerCase();
  if (msg.includes("invalid login credentials")) return "Courriel ou mot de passe incorrect.";
  if (msg.includes("email not confirmed")) return "Courriel non confirmé. Vérifiez votre boîte de réception.";
  if (msg.includes("too many requests")) return "Trop de tentatives. Réessayez dans quelques minutes.";
  return "Connexion impossible. Vérifiez vos identifiants.";
}
async function handleSignedIn(user) {
  currentUser = user;
  const loaded = await loadFromSupabase();
  if (!loaded) {
    // Ne JAMAIS garder les données de démo après une connexion Supabase :
    // un foyer vide + un message d'erreur visible, sinon l'utilisateur
    // croit que la démo est ses vraies données. Le cache hors-ligne n'est
    // utilisé que si le foyer a bien été créé (HOUSEHOLD_ID défini),
    // donc que les données en cache sont réelles.
    syncError = "Erreur de synchronisation : foyer non créé. Vérifiez la console du navigateur.";
    state = HOUSEHOLD_ID ? (loadCache() || emptyState()) : emptyState();
  } else {
    syncError = null;
  }
  syncSettingsInputs();
  showApp();
  showTab("budget");
}
function handleSignedOut() {
  currentUser = null;
  HOUSEHOLD_ID = null;
  myOwnerKey = "person1";
  settingsRowId = null;
  syncError = null;
  if (realtimeChannel && supabase) { supabase.removeChannel(realtimeChannel); realtimeChannel = null; }
  state = loadDemo();
  showLogin();
}
async function initAuth() {
  if (!HAS_SUPABASE) { showApp(); showTab("budget"); return; }
  if (!supabase) {
    showLogin(supabaseLoadFailed
      ? "Impossible de charger Supabase. Vérifiez votre connexion internet puis rechargez la page."
      : "Configuration Supabase incomplète.");
    return;
  }
  supabase.auth.onAuthStateChange(async (event, session) => {
    if (authBusy) return;
    if (event === "SIGNED_IN" && session?.user) {
      if (currentUser?.id === session.user.id && HOUSEHOLD_ID) return;
      authBusy = true;
      try { await handleSignedIn(session.user); } finally { authBusy = false; }
    } else if (event === "SIGNED_OUT") {
      handleSignedOut();
    }
  });
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user) {
    authBusy = true;
    try { await handleSignedIn(session.user); } finally { authBusy = false; }
  } else {
    showLogin();
  }
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = $("#loginError");
  errEl.hidden = true;
  const btn = $("#loginSubmit");
  btn.disabled = true;
  btn.textContent = "Connexion…";
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: $("#loginEmail").value.trim(),
      password: $("#loginPassword").value,
    });
    if (error) { errEl.textContent = loginErrorMessage(error); errEl.hidden = false; }
    // Succès : onAuthStateChange prend le relais (bootstrap + chargement).
  } catch {
    errEl.textContent = "Impossible de joindre Supabase. Vérifiez votre connexion.";
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Se connecter";
  }
});
$("#signOutBtn").addEventListener("click", async () => {
  if (supabase) await supabase.auth.signOut();
});

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------
initPalette();
syncSettingsInputs();
await initAuth();
