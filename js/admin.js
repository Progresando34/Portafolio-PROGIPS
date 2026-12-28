import { auth, db } from "./firebase.js";
import {
  browserLocalPersistence, onAuthStateChanged, sendPasswordResetEmail,
  setPersistence, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDocs, onSnapshot, query, orderBy, limit, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { iconCatalog, iconSvg } from "./icons.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const DEFAULT_PORTFOLIO_COLOR = "#639a33";
const COMMERCIAL_GUIDES = new Set(["cucuta.html", "ocana.html"]);
const loginPanel = $("#login-panel");
const appPanel = $("#app-panel");
const portfolioForm = $("#portfolio-form");
const sectionForm = $("#section-form");
const itemForm = $("#item-form");
const sectionsContainer = $("#sections-container");
const sectionIconIds = new Set([
  "grid", "stethoscope", "package", "flask", "clock", "heart", "activity", "microscope",
  "syringe", "pill", "scan", "thermometer", "baby", "tooth", "eye", "ear", "brain",
  "bone", "bed", "ambulance", "chart", "clipboard", "document", "badge", "xray",
  "ultrasound", "height-course", "training", "occupational-health"
]);
const legacyIcons = { "▦": "grid", "＋": "stethoscope", "◇": "package", "⚕": "flask", "◷": "clock", "✦": "sparkles" };

let currentUser = null;
let portfolios = [];
let sites = [];
let currentData = null;
let previewedIPC = null;
let toastTimer;
let confirmationResolver = null;
let returnToEditorAfterSiteSave = false;
let selectedSectionIcon = "grid";
let componentDraft = [];
let unsubscribeActivity = null;
let activityEntries = [];
let seenActivityIds = new Set();

const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const isValidColorHex = (value) => /^#[\da-f]{6}$/i.test(value || "");
const isAuthenticated = () => currentUser !== null;
const newId = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const field = (name) => portfolioForm.elements.namedItem(name);
const canonicalIcon = (icon) => legacyIcons[icon] || icon || "grid";
function guideFileForSiteName(name) {
  const normalized = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  if (normalized.includes("cucuta")) return "cucuta.html";
  if (normalized.includes("ocana")) return "ocana.html";
  return "";
}
function configuredGuideFile(site) {
  if (!site || !Object.prototype.hasOwnProperty.call(site, "guideFile")) return guideFileForSiteName(site?.name);
  return COMMERCIAL_GUIDES.has(site.guideFile) ? site.guideFile : "";
}

function showMessage(element, message, error = false) {
  if (element.id === "app-message") {
    clearTimeout(toastTimer);
    element.textContent = message;
    element.classList.remove("hidden", "error");
    if (error) element.classList.add("error");
    toastTimer = setTimeout(() => element.classList.add("hidden"), 5200);
    return;
  }
  element.textContent = message;
  element.classList.toggle("error", error);
}

$$("[data-icon-svg]").forEach((node) => { node.innerHTML = iconSvg(node.dataset.iconSvg); });

const passwordInput = $("#login-password");
const passwordToggle = $("#toggle-password");
passwordToggle.innerHTML = iconSvg("eye");
passwordToggle.addEventListener("click", () => {
  const reveal = passwordInput.type === "password";
  passwordInput.type = reveal ? "text" : "password";
  passwordToggle.innerHTML = iconSvg(reveal ? "eye-off" : "eye");
  passwordToggle.setAttribute("aria-label", reveal ? "Ocultar contraseña" : "Mostrar contraseña");
  passwordToggle.setAttribute("aria-pressed", String(reveal));
});

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  showMessage($("#login-message"), "Conectando…");
  try {
    await setPersistence(auth, browserLocalPersistence);
    await signInWithEmailAndPassword(auth, form.get("email"), form.get("password"));
  } catch (error) {
    showMessage($("#login-message"), friendlyError(error), true);
  }
});

$("#reset-password").addEventListener("click", async () => {
  const emailField = $("#login-form").elements.namedItem("email");
  const email = emailField.value.trim();
  if (!email) {
    showMessage($("#login-message"), "Escribe tu correo electrónico y luego selecciona «¿Olvidaste tu contraseña?».", true);
    emailField.focus();
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    showMessage($("#login-message"), "Si el correo corresponde a una cuenta, Firebase enviará un enlace para restablecer la contraseña.");
  } catch (error) {
    showMessage($("#login-message"), friendlyError(error), true);
  }
});

$("#logout-button").addEventListener("click", () => {
  signOut(auth).catch((error) => showMessage($("#app-message"), friendlyError(error), true));
});

$("#activity-toggle").addEventListener("click", () => {
  const isOpening = $("#activity-panel").classList.contains("hidden");
  $("#activity-panel").classList.toggle("hidden", !isOpening);
  $("#activity-toggle").setAttribute("aria-expanded", String(isOpening));
  if (isOpening) markActivityAsSeen();
});
$("#activity-close").addEventListener("click", closeActivityPanel);
document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element) || !event.target.closest(".activity-center")) closeActivityPanel();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeActivityPanel();
});

function closeActivityPanel() {
  $("#activity-panel").classList.add("hidden");
  $("#activity-toggle").setAttribute("aria-expanded", "false");
}

function markActivityAsSeen() {
  activityEntries.forEach((entry) => seenActivityIds.add(entry.id));
  seenActivityIds = new Set([...seenActivityIds].slice(-100));
  try {
    localStorage.setItem(`comportal-activity-seen-${currentUser.uid}`, JSON.stringify([...seenActivityIds]));
  } catch (error) {
    showMessage($("#app-message"), `No se pudo guardar el estado de lectura de la campana: ${friendlyError(error)}`, true);
  }
  renderActivityFeed();
}

function startActivityFeed() {
  unsubscribeActivity?.();
  activityEntries = [];
  try {
    const savedIds = JSON.parse(localStorage.getItem(`comportal-activity-seen-${currentUser.uid}`) || "[]");
    seenActivityIds = new Set(Array.isArray(savedIds) ? savedIds.filter((id) => typeof id === "string") : []);
  } catch (error) {
    seenActivityIds = new Set();
    showMessage($("#app-message"), `No se pudo recuperar el estado de lectura de la campana: ${friendlyError(error)}`, true);
  }
  renderActivityFeed();
  unsubscribeActivity = onSnapshot(
    query(collection(db, "activity"), orderBy("createdAt", "desc"), limit(30)),
    (snapshot) => {
      activityEntries = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
      renderActivityFeed();
      if (!$("#activity-panel").classList.contains("hidden")) markActivityAsSeen();
    },
    (error) => {
      $("#activity-list").textContent = `No se pudo cargar la actividad: ${friendlyError(error)}`;
      showMessage($("#app-message"), friendlyError(error), true);
    }
  );
}

function renderActivityFeed() {
  const holder = $("#activity-list");
  const badge = $("#activity-badge");
  const unseenCount = activityEntries.filter((entry) => !seenActivityIds.has(entry.id)).length;
  badge.classList.toggle("hidden", unseenCount === 0);
  badge.textContent = unseenCount > 99 ? "99+" : String(unseenCount);
  $("#activity-toggle").setAttribute(
    "aria-label",
    unseenCount ? `Cambios recientes: ${unseenCount} sin revisar` : "Cambios recientes"
  );
  holder.replaceChildren();
  if (!activityEntries.length) {
    holder.innerHTML = '<p class="activity-empty">Aún no hay cambios registrados.</p>';
    return;
  }
  activityEntries.forEach((entry) => {
    const card = document.createElement("article");
    card.className = "activity-entry";
    const heading = document.createElement("div");
    heading.className = "activity-entry-heading";
    const title = document.createElement("strong");
    title.textContent = entry.title || "Cambio guardado";
    const timestamp = document.createElement("time");
    timestamp.textContent = entry.createdAt?.toDate
      ? entry.createdAt.toDate().toLocaleString("es-CO")
      : "Reciente";
    heading.append(title, timestamp);
    const meta = document.createElement("p");
    meta.textContent = [entry.site, entry.actorName || entry.actorEmail].filter(Boolean).join(" · ");
    card.append(heading, meta);
    const summary = document.createElement("ul");
    (entry.changeSummary || []).slice(0, 4).forEach((change) => {
      const item = document.createElement("li");
      item.textContent = change;
      summary.append(item);
    });
    if (summary.childElementCount) card.append(summary);
    holder.append(card);
  });
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    unsubscribeActivity?.();
    unsubscribeActivity = null;
    activityEntries = [];
    seenActivityIds = new Set();
    renderActivityFeed();
    closeActivityPanel();
    appPanel.classList.add("hidden");
    loginPanel.classList.remove("hidden");
    $("#account-bar").classList.add("hidden");
    return;
  }
  loginPanel.classList.add("hidden");
  appPanel.classList.remove("hidden");
  $("#account-bar").classList.remove("hidden");
  $("#account-email").textContent = user.email || user.uid;
  $("#account-avatar").textContent = (user.email || "P").slice(0, 1).toUpperCase();
  startActivityFeed();
  try {
    await loadPortfolios();
    await loadSites();
    showView("dashboard");
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
});

function friendlyError(error) {
  const codes = {
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/invalid-email": "El formato del correo electrónico no es válido.",
    "auth/too-many-requests": "Demasiados intentos. Espera e inténtalo de nuevo.",
    "auth/network-request-failed": "No se pudo conectar con Firebase Authentication. Verifica tu conexión.",
    "auth/operation-not-allowed": "Email/Password no está habilitado en Firebase Authentication.",
    "permission-denied": "La sesión sigue iniciada, pero Firestore rechazó la operación. Verifica que hayas publicado firestore.rules.",
    "unavailable": "No se pudo conectar con Firebase. Verifica tu conexión."
  };
  return codes[error.code] || error.message || "Ocurrió un error inesperado.";
}

async function loadPortfolios() {
  try {
    const snapshot = await getDocs(query(collection(db, "portfolios"), orderBy("updatedAt", "desc"), limit(100)));
    portfolios = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
    renderPortfolioList();
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
    throw error;
  }
}

async function loadSites() {
  const snapshot = await getDocs(collection(db, "sites"));
  sites = snapshot.docs
    .map((entry) => ({ id: entry.id, ...entry.data() }))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "es"));
  renderSites();
  renderSiteOptions(field("site").value);
}

function renderSites() {
  const holder = $("#sites-list");
  holder.innerHTML = sites.map((site) => {
    const guideFile = configuredGuideFile(site);
    return `<article class="site-option"><span class="icon-box">${iconSvg("building")}</span><strong>${safe(site.name)}</strong><label class="site-guide-field">Guía comercial<select data-site-guide="${safe(site.id)}"><option value="">Sin guía</option><option value="cucuta.html"${guideFile === "cucuta.html" ? " selected" : ""}>Cúcuta</option><option value="ocana.html"${guideFile === "ocana.html" ? " selected" : ""}>Ocaña</option></select></label><button class="button button-secondary" type="button" data-save-site-guide="${safe(site.id)}">Guardar</button><button class="text-button danger" type="button" data-remove-site="${safe(site.id)}">Eliminar</button></article>`;
  }).join("");
  $("#sites-empty").classList.toggle("hidden", sites.length > 0);
}

function renderSiteOptions(selected = "") {
  const select = $("#portfolio-site");
  if (!select) return;
  const knownNames = new Set(sites.map((site) => site.name));
  const legacyOption = selected && !knownNames.has(selected)
    ? `<option value="${safe(selected)}">${safe(selected)} (sede guardada)</option>`
    : "";
  select.innerHTML = `<option value="" disabled>Selecciona una sede</option>${sites.map((site) => `<option value="${safe(site.name)}">${safe(site.name)}</option>`).join("")}${legacyOption}`;
  select.value = selected;
}

function renderPortfolioList() {
  const holder = $("#portfolio-list");
  const search = $("#portfolio-search").value.trim().toLocaleLowerCase("es");
  const filtered = portfolios.filter((portfolio) => [
    portfolio.name, portfolio.site, portfolio.category, portfolio.year
  ].some((value) => String(value ?? "").toLocaleLowerCase("es").includes(search)));

  $("#stat-total").textContent = portfolios.length;
  $("#stat-published").textContent = portfolios.filter((portfolio) => portfolio.isPublished).length;
  $("#stat-drafts").textContent = portfolios.filter((portfolio) => !portfolio.isPublished).length;
  $("#dashboard-empty").classList.toggle("hidden", portfolios.length > 0);
  holder.classList.toggle("hidden", portfolios.length === 0);
  holder.replaceChildren();

  if (!filtered.length && portfolios.length) {
    holder.innerHTML = '<div class="empty-card"><h3>No encontramos coincidencias</h3><p>Prueba con otro nombre, sede o categoría.</p></div>';
    return;
  }

  filtered.forEach((portfolio) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "portfolio-card";
    card.style.setProperty("--card-color", isValidColorHex(portfolio.color) ? portfolio.color : DEFAULT_PORTFOLIO_COLOR);
    card.innerHTML = `<span class="portfolio-card-top"><img class="portfolio-symbol" src="img/LOGOIPS.png" alt=""><span class="status-pill${portfolio.isPublished ? " published" : ""}">${portfolio.isPublished ? "Publicado" : "Borrador"}</span></span><strong class="portfolio-card-name">${safe(portfolio.name || "Sin nombre")}</strong><span class="portfolio-card-description">${safe(portfolio.description || "Sin descripción")}</span><span class="portfolio-card-meta"><span>${safe(portfolio.site || "Sin sede")}</span><span>${safe(portfolio.category || "Sin categoría")}</span><span>${safe(portfolio.year || "")}</span></span>`;
    card.addEventListener("click", () => selectPortfolio(portfolio.id));
    holder.append(card);
  });
}

function blankPortfolio() {
  return {
    name: "", description: "", site: "", category: "", year: new Date().getFullYear(),
    color: DEFAULT_PORTFOLIO_COLOR, columns: ["Tarifa"], sections: [], slug: "", ipcHistory: [],
    includeGuide: true
  };
}

function getPublicUrl(slug = currentData?.slug) {
  return slug ? new URL(`public.html?slug=${encodeURIComponent(slug)}`, location.href).href : "";
}

function updatePublicationControls() {
  const published = Boolean(currentData?.id && currentData?.isPublished && currentData?.slug);
  $("#public-link-panel").classList.toggle("hidden", !published);
  $("#copy-link").classList.toggle("hidden", !published);
  $("#open-public-link").classList.toggle("hidden", !published);
  if (published) {
    const url = getPublicUrl();
    $("#public-url").value = url;
    $("#open-public-link").href = url;
  }
}

function selectPortfolio(id) {
  const portfolio = portfolios.find((entry) => entry.id === id);
  if (portfolio) openEditor(portfolio);
}

function openEditor(data) {
  currentData = structuredClone(data);
  previewedIPC = null;
  field("id").value = data.id || "";
  ["name", "site", "category", "year", "color", "description", "slug"].forEach((key) => {
    field(key).value = data[key] ?? "";
  });
  $("#include-commercial-guide").checked = data.includeGuide !== false;
  renderSiteOptions(data.site || "");
  $("#editor-title").textContent = data.id ? data.name : "Nuevo portafolio";
  $("#editor-subtitle").textContent = data.id
    ? `${data.site || "Sede pendiente"} · ${data.category || "Categoría pendiente"} · Vigencia ${data.year || new Date().getFullYear()}`
    : "Completa los datos generales y organiza el contenido por secciones.";
  $("#editor-actions").classList.toggle("hidden", !data.id);
  updatePublicationControls();
  $("#publish-button").disabled = !data.id;
  $("#portfolio-form").classList.remove("hidden");
  $("#ipc-year").value = new Date().getFullYear();
  $("#ipc-preview").classList.add("hidden");
  $("#ipc-preview").textContent = "";
  $("#apply-ipc").textContent = "Previsualizar ajuste";
  renderSections();
  renderPriceFields();
  activateEditorTab("details");
  showView("editor");
  renderVersions();
}

function showView(view) {
  $("#dashboard-view").classList.toggle("hidden", view !== "dashboard");
  $("#sites-view").classList.toggle("hidden", view !== "sites");
  $("#editor-view").classList.toggle("hidden", view !== "editor");
  const labels = { dashboard: "Resumen", sites: "Sedes", editor: "Editor de portafolio" };
  $("#page-breadcrumb").textContent = labels[view] || "Portafolios";
  $$(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.nav === view));
  closeMobileSidebar();
}

function activateEditorTab(tab) {
  $$(".editor-tab").forEach((button) => {
    const active = button.dataset.editorTab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  $$("[data-editor-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.editorPanel !== tab));
  const labels = { details: "Información general", content: "Contenido", pricing: "Tarifas e IPC", history: "Versiones" };
  $("#page-breadcrumb").textContent = labels[tab] || "Editor de portafolio";
  const activeNav = tab === "pricing" ? "ipc" : tab === "history" ? "history" : "";
  $$(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.nav === activeNav));
  if (tab === "history") renderVersions();
}

$$("[data-nav]").forEach((button) => button.addEventListener("click", () => {
  const destination = button.dataset.nav;
  returnToEditorAfterSiteSave = false;
  if (destination === "sites") {
    showView("sites");
    return;
  }
  if (destination === "dashboard") {
    showView("dashboard");
    return;
  }
  if (!currentData?.id) {
    showMessage($("#app-message"), "Escoge primero el portafolio para acceder a esta sección.", true);
    return;
  }
  showView("editor");
  activateEditorTab(destination === "ipc" ? "pricing" : "history");
}));

$$("[data-editor-tab]").forEach((button) => button.addEventListener("click", () => activateEditorTab(button.dataset.editorTab)));

function startNewPortfolio() {
  if (!isAuthenticated()) return;
  openEditor(blankPortfolio());
}

$("#new-portfolio").addEventListener("click", startNewPortfolio);
$("#sidebar-new-portfolio").addEventListener("click", startNewPortfolio);
$$("[data-create-portfolio]").forEach((button) => button.addEventListener("click", startNewPortfolio));
$("#back-to-dashboard").addEventListener("click", () => showView("dashboard"));
$("#portfolio-search").addEventListener("input", renderPortfolioList);

function renderSections() {
  const sections = currentData?.sections || [];
  $("#sections-empty").classList.toggle("hidden", sections.length > 0);
  sectionsContainer.replaceChildren();

  sections.forEach((section) => {
    const card = document.createElement("article");
    card.className = "section-card";
    const itemCount = (section.items || []).length;
    const items = (section.items || []).map((item) => {
      const prices = Object.entries(item.prices || {}).map(([column, value]) =>
        `<span class="price-chip">${safe(column)}: ${safe(value || "—")}</span>`
      ).join("");
      const components = item.components?.length ? item.components : (item.list || []).map((name) => ({ name }));
      const list = components.length ? `<p>${components.length} componentes: ${safe(components.slice(0, 3).map((component) => component.name).join(" · "))}${components.length > 3 ? " …" : ""}</p>` : "";
      const ipcStatus = item.applyIPC === false ? '<span class="ipc-excluded">Excluido de IPC</span>' : "";
      return `<div class="item-row"><div class="item-main"><div class="item-name-line"><h4>${safe(item.name)}</h4>${ipcStatus}</div>${item.description ? `<p>${safe(item.description)}</p>` : ""}${item.schedule ? `<p>${iconSvg("clock")} ${safe(item.schedule)}</p>` : ""}${list}<div class="item-row-prices">${prices}</div></div><div class="item-actions"><button class="text-button" type="button" data-action="edit-item" data-section-id="${safe(section.id)}" data-item-id="${safe(item.id)}">Editar</button><button class="text-button danger" type="button" data-action="delete-item" data-section-id="${safe(section.id)}" data-item-id="${safe(item.id)}">Eliminar</button></div></div>`;
    }).join("");
    card.innerHTML = `<header class="section-card-head"><div class="section-title"><span class="section-icon-box">${iconSvg(canonicalIcon(section.icon))}</span><div><h3>${safe(section.name)} <span class="section-count">${itemCount} ${itemCount === 1 ? "elemento" : "elementos"}</span></h3></div></div><div class="section-actions"><button class="text-button" type="button" data-action="edit-section" data-section-id="${safe(section.id)}">Editar</button><button class="text-button danger" type="button" data-action="delete-section" data-section-id="${safe(section.id)}">Eliminar</button></div></header><div class="section-items">${items || '<div class="section-empty">Esta sección todavía no tiene elementos.</div>'}<div class="add-item-row"><button class="add-item-button" type="button" data-action="add-item" data-section-id="${safe(section.id)}"><span>＋</span> Agregar elemento</button></div></div>`;
    sectionsContainer.append(card);
  });
}

sectionsContainer.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const section = currentData.sections.find((entry) => entry.id === button.dataset.sectionId);
  const item = section?.items?.find((entry) => entry.id === button.dataset.itemId);
  switch (button.dataset.action) {
    case "add-item":
      openItemDialog(null, section.id);
      break;
    case "edit-item":
      openItemDialog(item, section.id);
      break;
    case "delete-item":
      if (await askConfirmation("Eliminar elemento", `¿Eliminar «${item?.name || "este elemento"}»?`, "Eliminar")) {
        section.items = section.items.filter((entry) => entry.id !== item.id);
        renderSections();
        showMessage($("#app-message"), "Elemento eliminado del borrador.");
      }
      break;
    case "edit-section":
      openSectionDialog(section);
      break;
    case "delete-section":
      if (await askConfirmation("Eliminar sección", `Se eliminará «${section.name}» y sus ${(section.items || []).length} elementos del borrador.`, "Eliminar sección")) {
        currentData.sections = currentData.sections.filter((entry) => entry.id !== section.id);
        renderSections();
        showMessage($("#app-message"), "Sección eliminada del borrador.");
      }
      break;
  }
});

function renderIconPicker(selected = "grid", search = "") {
  const term = search.trim().toLocaleLowerCase("es");
  const icons = iconCatalog.filter((icon) =>
    (sectionIconIds.has(icon.id) || icon.id === selected)
    && `${icon.label} ${icon.id}`.toLocaleLowerCase("es").includes(term)
  );
  $("#icon-picker").innerHTML = icons.map((icon) =>
    `<button class="icon-choice${icon.id === selected ? " selected" : ""}" type="button" data-icon-choice="${icon.id}" aria-label="${safe(icon.label)}" title="${safe(icon.label)}" aria-pressed="${icon.id === selected}">${iconSvg(icon.id)}</button>`
  ).join("");
}

$("#icon-picker").addEventListener("click", (event) => {
  const choice = event.target.closest("[data-icon-choice]");
  if (!choice) return;
  selectedSectionIcon = choice.dataset.iconChoice;
  $$(".icon-choice", $("#icon-picker")).forEach((button) => {
    const selected = button === choice;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
});

$("#icon-search").addEventListener("input", () => renderIconPicker(selectedSectionIcon, $("#icon-search").value));

function openSectionDialog(section = null) {
  sectionForm.reset();
  $("#icon-search").value = "";
  sectionForm.elements.namedItem("id").value = section?.id || "";
  sectionForm.elements.namedItem("name").value = section?.name || "";
  $("#section-dialog-title").textContent = section ? "Editar sección" : "Nueva sección";
  selectedSectionIcon = canonicalIcon(section?.icon);
  renderIconPicker(selectedSectionIcon);
  $("#section-dialog").showModal();
}

$("#add-section").addEventListener("click", () => openSectionDialog());
$$("[data-create-section]").forEach((button) => button.addEventListener("click", () => openSectionDialog()));

sectionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!currentData) return;
  const id = sectionForm.elements.namedItem("id").value;
  const name = sectionForm.elements.namedItem("name").value.trim();
  const icon = selectedSectionIcon;
  const existing = currentData.sections.find((section) => section.id === id);
  if (existing) {
    existing.name = name;
    existing.icon = icon;
  } else {
    currentData.sections = currentData.sections || [];
    currentData.sections.push({ id: newId(), name, icon, items: [] });
  }
  $("#section-dialog").close();
  renderSections();
  showMessage($("#app-message"), existing ? "Sección actualizada." : "Sección agregada al borrador.");
});

function renderPriceFields(prices = {}) {
  const columns = currentData?.columns?.length ? currentData.columns : ["Tarifa"];
  $("#item-prices").innerHTML = columns.map((column, index) =>
    `<label>${safe(column)}<input data-price-index="${index}" value="${safe(prices[column] ?? "")}" placeholder="Precio o N/A"></label>`
  ).join("");
}

function renderComponents() {
  const holder = $("#components-list");
  holder.replaceChildren();
  componentDraft.forEach((component, index) => {
    const fragment = $("#component-row-template").content.cloneNode(true);
    const row = $(".component-row", fragment);
    row.dataset.componentIndex = index;
    $(".component-row-title", row).textContent = `Componente ${index + 1}`;
    $$("[data-component-field]", row).forEach((input) => {
      input.value = component[input.dataset.componentField] || "";
    });
    holder.append(fragment);
  });
}

function openItemDialog(item = null, sectionId = "") {
  if (!currentData?.sections?.length) {
    showMessage($("#app-message"), "Agrega una sección antes de crear elementos.", true);
    return;
  }
  itemForm.reset();
  itemForm.elements.namedItem("id").value = item?.id || "";
  const sectionSelect = $("#item-section");
  sectionSelect.innerHTML = currentData.sections.map((section) =>
    `<option value="${safe(section.id)}">${safe(section.name)}</option>`
  ).join("");
  sectionSelect.value = sectionId || currentData.sections[0].id;
  itemForm.elements.namedItem("name").value = item?.name || "";
  itemForm.elements.namedItem("description").value = item?.description || "";
  itemForm.elements.namedItem("schedule").value = item?.schedule || "";
  itemForm.elements.namedItem("extra").value = JSON.stringify(item?.extra || {});
  itemForm.elements.namedItem("listStyle").value = item?.listStyle || "bullet";
  $("#item-apply-ipc").checked = item?.applyIPC !== false;
  componentDraft = item?.components?.length
    ? item.components.map((component) => ({ name: component.name || "", description: component.description || "", schedule: component.schedule || "" }))
    : (item?.list || []).map((name) => ({ name: String(name), description: "", schedule: "" }));
  const hasComponents = componentDraft.length > 0;
  $("#item-has-components").checked = hasComponents;
  $("#components-panel").classList.toggle("hidden", !hasComponents);
  renderComponents();
  renderPriceFields(item?.prices || {});
  $("#item-dialog-title").textContent = item ? "Editar elemento" : "Nuevo elemento";
  $("#item-form").querySelector('[type="submit"]').textContent = item ? "Guardar cambios" : "Guardar elemento";
  $("#item-dialog").showModal();
}

$("#item-has-components").addEventListener("change", () => {
  const visible = $("#item-has-components").checked;
  if (visible && !componentDraft.length) componentDraft.push({ name: "", description: "", schedule: "" });
  $("#components-panel").classList.toggle("hidden", !visible);
  renderComponents();
});

$("#add-component").addEventListener("click", () => {
  componentDraft.push({ name: "", description: "", schedule: "" });
  renderComponents();
});

$("#components-list").addEventListener("input", (event) => {
  const input = event.target.closest("[data-component-field]");
  if (!input) return;
  const row = input.closest("[data-component-index]");
  const component = componentDraft[Number(row.dataset.componentIndex)];
  component[input.dataset.componentField] = input.value;
  if (input.dataset.componentField === "name") {
    $(".component-row-title", row).textContent = input.value.trim() || `Componente ${Number(row.dataset.componentIndex) + 1}`;
  }
});

$("#components-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-component]");
  if (!button) return;
  const row = button.closest("[data-component-index]");
  componentDraft.splice(Number(row.dataset.componentIndex), 1);
  renderComponents();
});

itemForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!currentData) return;
  let extra = {};
  try {
    extra = itemForm.elements.namedItem("extra").value.trim()
      ? JSON.parse(itemForm.elements.namedItem("extra").value) : {};
  } catch {
    showMessage($("#app-message"), "Los campos adicionales deben contener JSON válido.", true);
    return;
  }
  if (!extra || Array.isArray(extra) || typeof extra !== "object") {
    showMessage($("#app-message"), "Los campos adicionales deben ser un objeto JSON.", true);
    return;
  }
  const id = itemForm.elements.namedItem("id").value || newId();
  const section = currentData.sections.find((entry) => entry.id === itemForm.elements.namedItem("section").value);
  const components = $("#item-has-components").checked
    ? componentDraft.map((component) => ({
      name: component.name.trim(),
      description: component.description.trim(),
      schedule: component.schedule.trim()
    })).filter((component) => component.name || component.description || component.schedule)
    : [];
  if ($("#item-has-components").checked && (!components.length || components.some((component) => !component.name))) {
    showMessage($("#app-message"), "Completa el nombre de cada componente o desactiva la lista.", true);
    return;
  }
  const prices = {};
  $$("#item-prices [data-price-index]").forEach((input) => {
    prices[currentData.columns[Number(input.dataset.priceIndex)]] = input.value.trim();
  });
  const item = {
    id,
    name: itemForm.elements.namedItem("name").value.trim(),
    description: itemForm.elements.namedItem("description").value.trim(),
    schedule: itemForm.elements.namedItem("schedule").value.trim(),
    components,
    listStyle: itemForm.elements.namedItem("listStyle").value,
    prices,
    applyIPC: $("#item-apply-ipc").checked,
    extra
  };
  const existingSection = currentData.sections.find((entry) => entry.items?.some((candidate) => candidate.id === id));
  if (existingSection) existingSection.items = existingSection.items.filter((entry) => entry.id !== id);
  section.items = section.items || [];
  section.items.push(item);
  $("#item-dialog").close();
  renderSections();
  showMessage($("#app-message"), existingSection ? "Elemento actualizado." : "Elemento agregado al borrador.");
});

$$("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => {
  const dialog = document.getElementById(button.dataset.closeDialog);
  if (dialog?.open) dialog.close();
}));

function askConfirmation(title, message, actionLabel) {
  $("#confirm-title").textContent = title;
  $("#confirm-message").textContent = message;
  $("#confirm-action").textContent = actionLabel;
  $("#confirm-dialog").showModal();
  return new Promise((resolve) => { confirmationResolver = resolve; });
}

$("#confirm-form").addEventListener("submit", (event) => {
  event.preventDefault();
  $("#confirm-dialog").close();
  confirmationResolver?.(true);
  confirmationResolver = null;
});

$("#confirm-cancel").addEventListener("click", () => {
  $("#confirm-dialog").close();
  confirmationResolver?.(false);
  confirmationResolver = null;
});

$("#confirm-cancel-secondary").addEventListener("click", () => {
  $("#confirm-dialog").close();
  confirmationResolver?.(false);
  confirmationResolver = null;
});

$("#confirm-dialog").addEventListener("cancel", () => {
  confirmationResolver?.(false);
  confirmationResolver = null;
});

function readForm() {
  const id = field("id").value || newId();
  const name = field("name").value.trim();
  const columns = currentData?.columns?.length ? currentData.columns : ["Tarifa"];
  const isNew = !field("id").value;
  const portfolioData = { ...currentData };
  const selectedSite = field("site").value;
  const siteConfig = sites.find((site) => site.name === selectedSite);
  const guideFile = siteConfig
    ? configuredGuideFile(siteConfig)
    : guideFileForSiteName(selectedSite) || (currentData?.site === selectedSite && currentData?.guideFile) || "";
  delete portfolioData.logoUrl;
  return {
    ...portfolioData,
    id,
    name,
    description: field("description").value.trim(),
    site: field("site").value.trim(),
    includeGuide: $("#include-commercial-guide").checked,
    guideFile,
    category: field("category").value.trim(),
    year: Number(field("year").value),
    color: field("color").value,
    columns,
    slug: currentData.slug || `${slugify(name)}-${id.slice(0, 8)}`,
    updatedAt: serverTimestamp(),
    updatedBy: currentUser.uid,
    ...(isNew ? { createdAt: serverTimestamp(), createdBy: currentUser.uid, isPublished: false } : {})
  };
}

function sameSnapshotValue(first, second) {
  const normalize = (value) => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key])]));
    }
    return value ?? null;
  };
  return JSON.stringify(normalize(first)) === JSON.stringify(normalize(second));
}

function snapshotChangeSummary(previous, current) {
  const changes = [];
  let omitted = 0;
  const addChange = (change) => {
    if (changes.length < 16) changes.push(change);
    else omitted += 1;
  };
  if (!previous) {
    addChange("Primera versión del portafolio.");
    addChange(`${(current.sections || []).length} secciones · ${(current.sections || []).reduce((total, section) => total + (section.items || []).length, 0)} servicios o elementos.`);
    return changes;
  }

  const portfolioFields = [
    ["name", "Nombre"], ["description", "Descripción"], ["site", "Sede"],
    ["category", "Categoría"], ["year", "Año de vigencia"], ["color", "Color"],
    ["columns", "Columnas de tarifas"], ["includeGuide", "Configuración de guía comercial"],
    ["guideFile", "Guía asociada"]
  ];
  const changedFields = portfolioFields
    .filter(([key]) => !sameSnapshotValue(previous[key], current[key]))
    .map(([, label]) => label);
  if (!sameSnapshotValue(previous.ipcHistory ?? previous.priceAdjustments, current.ipcHistory ?? current.priceAdjustments)) {
    changedFields.push("Historial de ajustes IPC");
  }
  if (changedFields.length) addChange(`Datos generales actualizados: ${changedFields.join(", ")}.`);

  const sectionKey = (section, index) => section.id || `legacy-section-${index}-${section.name || ""}`;
  const oldSections = new Map((previous.sections || []).map((section, index) => [sectionKey(section, index), section]));
  const newSections = new Map((current.sections || []).map((section, index) => [sectionKey(section, index), section]));
  for (const [key, section] of newSections) {
    const oldSection = oldSections.get(key);
    if (!oldSection) {
      addChange(`Sección agregada: ${section.name || "Sin nombre"}.`);
      continue;
    }
    if (!sameSnapshotValue([oldSection.name, oldSection.icon], [section.name, section.icon])) {
      addChange(`Sección actualizada: ${oldSection.name || section.name}.`);
    }
    const itemKey = (item, index) => item.id || `legacy-item-${index}-${item.name || ""}`;
    const oldItems = new Map((oldSection.items || []).map((item, index) => [itemKey(item, index), item]));
    const newItems = new Map((section.items || []).map((item, index) => [itemKey(item, index), item]));
    for (const [itemId, item] of newItems) {
      const oldItem = oldItems.get(itemId);
      if (!oldItem) {
        addChange(`Elemento agregado en ${section.name}: ${item.name || "Sin nombre"}.`);
        continue;
      }
      const itemFields = ["name", "description", "schedule", "components", "list", "listStyle", "prices", "applyIPC", "extra"];
      const changedItemFields = itemFields.filter((fieldName) => !sameSnapshotValue(oldItem[fieldName], item[fieldName]));
      if (changedItemFields.length) addChange(`Elemento actualizado: ${item.name || oldItem.name || "Sin nombre"} (${changedItemFields.map((name) => ({
        name: "nombre", description: "descripción", schedule: "horario", components: "componentes",
        list: "listado", listStyle: "formato del listado", prices: "tarifas", applyIPC: "ajuste IPC", extra: "campos adicionales"
      }[name])).join(", ")}).`);
    }
    for (const [itemId, item] of oldItems) {
      if (!newItems.has(itemId)) addChange(`Elemento eliminado de ${oldSection.name}: ${item.name || "Sin nombre"}.`);
    }
  }
  for (const [key, section] of oldSections) {
    if (!newSections.has(key)) addChange(`Sección eliminada: ${section.name || "Sin nombre"}.`);
  }
  if (!changes.length) addChange("No se detectaron diferencias frente a la versión anterior.");
  if (omitted) changes.push(`${omitted} cambios adicionales.`);
  return changes;
}

function createActivityRecord(type, title, data, changeSummary) {
  return {
    type,
    title,
    portfolioName: data.name || "Portafolio sin nombre",
    site: data.site || "",
    actorName: currentUser.displayName || currentUser.email || "Usuario",
    actorEmail: currentUser.email || "",
    changeSummary,
    createdAt: serverTimestamp()
  };
}

function slugify(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

portfolioForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await saveDraft();
});

async function saveDraft() {
  if (!isAuthenticated() || !portfolioForm.checkValidity()) {
    if (!portfolioForm.checkValidity()) {
      activateEditorTab("details");
      portfolioForm.reportValidity();
    }
    return;
  }
  try {
    const data = readForm();
    const previous = portfolios.find((portfolio) => portfolio.id === data.id);
    const changeSummary = snapshotChangeSummary(previous, data);
    const batch = writeBatch(db);
    batch.set(doc(db, "portfolios", data.id), data);
    if (!previous || !changeSummary.some((change) => change.startsWith("No se detectaron"))) {
      const activityRef = doc(collection(db, "activity"));
      batch.set(activityRef, createActivityRecord(
        "draft_saved",
        `${previous ? "Borrador actualizado" : "Borrador creado"}: ${data.name || "Portafolio sin nombre"}`,
        data,
        changeSummary
      ));
    }
    await batch.commit();
    currentData = { ...data, updatedAt: new Date() };
    field("id").value = data.id;
    field("slug").value = data.slug;
    $("#editor-title").textContent = data.name;
    $("#editor-subtitle").textContent = `${data.site} · ${data.category} · Vigencia ${data.year}`;
    $("#editor-actions").classList.remove("hidden");
    $("#publish-button").disabled = false;
    updatePublicationControls();
    $("#save-status").textContent = "Borrador guardado";
    await loadPortfolios();
    showMessage($("#app-message"), "Borrador guardado. Puedes seguir editándolo antes de publicar.");
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
}

async function publishSnapshot(data, changeDescription) {
  const latestSnapshot = await getDocs(query(
    collection(db, "portfolios", data.id, "versions"),
    orderBy("createdAt", "desc"),
    limit(1)
  ));
  const previousVersion = latestSnapshot.empty ? null : latestSnapshot.docs[0].data();
  const changeSummary = snapshotChangeSummary(previousVersion, data);
  const versionRef = doc(collection(db, "portfolios", data.id, "versions"));
  const publicData = {
    name: data.name,
    description: data.description,
    site: data.site,
    includeGuide: data.includeGuide !== false,
    guideFile: data.guideFile || "",
    category: data.category,
    year: data.year,
    color: isValidColorHex(data.color) ? data.color : DEFAULT_PORTFOLIO_COLOR,
    columns: data.columns,
    sections: data.sections || [],
    priceAdjustments: (data.ipcHistory || []).map(({ percent, year, period, appliedAt }) => ({
      percent, year, period, appliedAt
    })),
    slug: data.slug,
    isPublished: true,
    publishedAt: serverTimestamp(),
    versionId: versionRef.id
  };
  const version = {
    ...publicData,
    changeDescription,
    changeSummary,
    createdAt: serverTimestamp(),
    createdBy: currentUser.uid,
    createdByEmail: currentUser.email || ""
  };
  const batch = writeBatch(db);
  const activityRef = doc(collection(db, "activity"));
  batch.set(doc(db, "portfolios", data.id), {
    ...data, isPublished: true, updatedAt: serverTimestamp(), updatedBy: currentUser.uid
  });
  batch.set(doc(db, "publicPortfolios", data.slug), publicData);
  batch.set(versionRef, version);
  batch.set(activityRef, createActivityRecord(
    "published",
    `${changeDescription}: ${data.name || "Portafolio sin nombre"}`,
    data,
    changeSummary
  ));
  return batch.commit();
}

$("#publish-button").addEventListener("click", async () => {
  if (!isAuthenticated()) return;
  if (!portfolioForm.checkValidity()) {
    activateEditorTab("details");
    portfolioForm.reportValidity();
    return;
  }
  try {
    const data = readForm();
    if (!data.name || !data.site || !data.category) throw new Error("Completa el nombre, la sede y la categoría antes de publicar.");
    if (data.includeGuide && !COMMERCIAL_GUIDES.has(data.guideFile)) {
      throw new Error("La sede no tiene una guía comercial asociada. Configúrala en el menú Sedes o desmarca «Incluir guía comercial».");
    }
    await publishSnapshot(data, "Publicación de cambios");
    currentData = { ...data, isPublished: true };
    field("id").value = data.id;
    field("slug").value = data.slug;
    updatePublicationControls();
    await loadPortfolios();
    await renderVersions();
    showMessage($("#app-message"), "Publicado correctamente. El enlace público permanente está listo.");
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
});

$("#copy-link").addEventListener("click", async () => {
  if (!currentData?.isPublished || !currentData?.slug) return;
  const link = getPublicUrl();
  try {
    await navigator.clipboard.writeText(link);
    showMessage($("#app-message"), "Enlace público copiado al portapapeles.");
  } catch {
    showMessage($("#app-message"), `No se pudo copiar automáticamente. Enlace: ${link}`, true);
  }
});

async function renderVersions() {
  if (!currentData?.id) {
    $("#versions-list").innerHTML = '<div class="empty-card"><h3>Aún no hay versiones</h3><p>La primera se creará cuando publiques el portafolio.</p></div>';
    return;
  }
  try {
    const versions = await getDocs(query(
      collection(db, "portfolios", currentData.id, "versions"),
      orderBy("createdAt", "desc"),
      limit(20)
    ));
    const holder = $("#versions-list");
    holder.replaceChildren();
    if (versions.empty) {
      holder.innerHTML = '<div class="empty-card"><h3>Aún no hay versiones</h3><p>La primera se creará cuando publiques el portafolio.</p></div>';
      return;
    }
    versions.forEach((entry) => {
      const version = entry.data();
      const date = version.createdAt?.toDate ? version.createdAt.toDate().toLocaleString("es-CO") : "Fecha no disponible";
      const row = document.createElement("div");
      row.className = "version-row";
      const details = document.createElement("div");
      details.className = "version-details";
      const heading = document.createElement("strong");
      heading.textContent = version.changeDescription || "Publicación";
      const metadata = document.createElement("small");
      metadata.textContent = `${date} · ${version.createdByEmail || version.createdBy || "Usuario"}`;
      const summary = document.createElement("ul");
      (version.changeSummary || ["Versión anterior sin resumen de cambios."]).forEach((change) => {
        const item = document.createElement("li");
        item.textContent = change;
        summary.append(item);
      });
      details.append(heading, metadata, summary);
      const restoreButton = document.createElement("button");
      restoreButton.className = "button button-secondary";
      restoreButton.type = "button";
      restoreButton.textContent = "Restaurar";
      restoreButton.addEventListener("click", () => restoreVersion(entry.id, version));
      row.append(details, restoreButton);
      holder.append(row);
    });
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
}

async function restoreVersion(versionId, version) {
  if (!await askConfirmation("Restaurar versión", "Se publicará una nueva versión con este contenido. El historial existente se conservará.", "Restaurar y publicar")) return;
  try {
    const data = {
      ...currentData,
      name: version.name ?? currentData.name,
      description: version.description ?? "",
      site: version.site ?? "",
      includeGuide: version.includeGuide !== false,
      guideFile: version.guideFile || "",
      category: version.category ?? "",
      year: version.year ?? currentData.year,
      color: isValidColorHex(version.color) ? version.color : DEFAULT_PORTFOLIO_COLOR,
      columns: Array.isArray(version.columns) && version.columns.length ? [...version.columns] : ["Tarifa"],
      sections: Array.isArray(version.sections) ? structuredClone(version.sections) : [],
      ipcHistory: Array.isArray(version.priceAdjustments)
        ? version.priceAdjustments.map(({ percent, year, period, appliedAt }) => ({ percent, year, period, appliedAt }))
        : [],
      id: currentData.id,
      slug: currentData.slug,
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid
    };
    await publishSnapshot(data, `Restauración de versión ${versionId}`);
    currentData = { ...data, updatedAt: new Date(), isPublished: true };
    openEditor(currentData);
    activateEditorTab("history");
    await loadPortfolios();
    showMessage($("#app-message"), "Versión restaurada y publicada como una nueva versión.");
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
}

function parsePrice(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.toUpperCase() === "N/A") return null;
  let normalized = raw.replace(/[$\s]/g, "");
  if (normalized.includes(",")) normalized = normalized.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) normalized = normalized.replace(/\./g, "");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

$("#apply-ipc").addEventListener("click", () => {
  if (!currentData || !isAuthenticated()) return;
  const percent = Number($("#ipc-percentage").value);
  const year = Number($("#ipc-year").value);
  const period = $("#ipc-period").value.trim();
  if (!Number.isFinite(percent) || percent < -100 || percent > 1000 || year < 2000 || year > 2200 || !period) {
    showMessage($("#app-message"), "Ingresa un porcentaje, año y período válidos.", true);
    return;
  }
  const changes = [];
  let excludedItems = 0;
  (currentData.sections || []).forEach((section) => (section.items || []).forEach((item) => {
    if (item.applyIPC === false) {
      excludedItems += 1;
      return;
    }
    Object.entries(item.prices || {}).forEach(([column, raw]) => {
      const number = parsePrice(raw);
      if (number === null) return;
      const updated = String(Math.round(number * (1 + percent / 100) * 100) / 100);
      changes.push({ item, column, old: String(raw).trim(), updated });
    });
  }));
  const signature = `${percent}:${year}:${period}:${excludedItems}|${changes.map(({ item, column, old, updated }) => `${item.id}:${column}:${old}:${updated}`).join("|")}`;
  const preview = $("#ipc-preview");
  if (!changes.length) {
    preview.textContent = "No se encontraron precios numéricos. Los campos vacíos y N/A permanecen intactos.";
    preview.classList.remove("hidden");
    previewedIPC = null;
    return;
  }
  if (previewedIPC !== signature) {
    previewedIPC = signature;
    preview.textContent = `Vista previa · ${percent}% · ${period} ${year} · ${changes.length} precio(s)${excludedItems ? ` · ${excludedItems} elemento(s) excluido(s)` : ""}\n${changes.slice(0, 18).map((change) => `${change.item.name} · ${change.column}: ${change.old} → ${change.updated}`).join("\n")}${changes.length > 18 ? `\n… y ${changes.length - 18} más` : ""}\nSelecciona «Aplicar ajuste» para continuar.`;
    preview.classList.remove("hidden");
    $("#apply-ipc").textContent = "Aplicar ajuste";
    return;
  }
  changes.forEach(({ item, column, updated }) => { item.prices[column] = updated; });
  currentData.ipcHistory = [...(currentData.ipcHistory || []), {
    percent, year, period, appliedAt: new Date().toISOString(), appliedBy: currentUser.uid,
    changes: changes.map(({ item, column, old, updated }) => ({ item: item.name, column, old, updated }))
  }];
  previewedIPC = null;
  $("#apply-ipc").textContent = "Previsualizar ajuste";
  preview.textContent = `Ajuste aplicado a ${changes.length} precio(s). Los valores anteriores y nuevos se muestran en el borrador. Guarda para conservar los cambios.\n${changes.slice(0, 18).map((change) => `${change.item.name} · ${change.column}: ${change.old} → ${change.updated}`).join("\n")}${changes.length > 18 ? `\n… y ${changes.length - 18} más` : ""}`;
  renderSections();
  showMessage($("#app-message"), `IPC aplicado a ${changes.length} precio(s). Guarda el borrador para conservarlo.`);
});

$("#portfolio-search").addEventListener("input", renderPortfolioList);

$("#copy-commercial-guide-link").addEventListener("click", async () => {
  const link = new URL("opcion.html", location.href).href;
  try {
    await navigator.clipboard.writeText(link);
    showMessage($("#app-message"), "Enlace de la guía comercial copiado.");
  } catch {
    showMessage($("#app-message"), `No se pudo copiar automáticamente. Enlace: ${link}`, true);
  }
});

$("#site-name").addEventListener("input", (event) => {
  const suggested = guideFileForSiteName(event.currentTarget.value);
  if (suggested) $("#site-guide-file").value = suggested;
});

$("#site-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("#site-name").value.trim();
  if (!name) return;
  if (sites.some((site) => site.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))) {
    showMessage($("#app-message"), "Ya existe una sede con ese nombre.", true);
    return;
  }
  try {
    const siteRef = doc(collection(db, "sites"));
    const data = {
      name,
      guideFile: $("#site-guide-file").value,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: currentUser.uid
    };
    const batch = writeBatch(db);
    batch.set(siteRef, data);
    batch.set(doc(collection(db, "activity")), createActivityRecord(
      "site_created",
      `Sede agregada: ${name}`,
      { name, site: name },
      [`Guía comercial: ${data.guideFile || "Sin guía"}.`]
    ));
    await batch.commit();
    $("#site-form").reset();
    await loadSites();
    if (returnToEditorAfterSiteSave) {
      returnToEditorAfterSiteSave = false;
      if (!field("site").value) field("site").value = name;
      showView("editor");
    }
    showMessage($("#app-message"), `Sede «${name}» agregada.`);
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
});

$("#sites-list").addEventListener("click", async (event) => {
  const saveGuideButton = event.target.closest("[data-save-site-guide]");
  if (saveGuideButton) {
    const site = sites.find((entry) => entry.id === saveGuideButton.dataset.saveSiteGuide);
    const guideSelect = saveGuideButton.closest(".site-option").querySelector("[data-site-guide]");
    if (!site || !guideSelect) return;
    try {
      const guideFile = guideSelect.value;
      const batch = writeBatch(db);
      batch.set(doc(db, "sites", site.id), {
        guideFile,
        updatedAt: serverTimestamp(),
        updatedBy: currentUser.uid
      }, { merge: true });
      batch.set(doc(collection(db, "activity")), createActivityRecord(
        "site_updated",
        `Guía de sede actualizada: ${site.name}`,
        { name: site.name, site: site.name },
        [`Guía comercial: ${site.guideFile || "Sin guía"} → ${guideFile || "Sin guía"}.`]
      ));
      await batch.commit();
      await loadSites();
      if (returnToEditorAfterSiteSave) {
        returnToEditorAfterSiteSave = false;
        showView("editor");
      }
      showMessage($("#app-message"), `Guía de «${site.name}» guardada.`);
    } catch (error) {
      showMessage($("#app-message"), friendlyError(error), true);
    }
    return;
  }
  const removeButton = event.target.closest("[data-remove-site]");
  if (!removeButton) return;
  const site = sites.find((entry) => entry.id === removeButton.dataset.removeSite);
  if (!site) return;
  const confirmed = await askConfirmation("Eliminar sede", `¿Quitar «${site.name}» de las opciones disponibles? Los portafolios existentes conservarán la sede que ya tienen guardada.`, "Quitar sede");
  if (!confirmed) return;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, "sites", site.id));
    batch.set(doc(collection(db, "activity")), createActivityRecord(
      "site_deleted",
      `Sede eliminada: ${site.name}`,
      { name: site.name, site: site.name },
      ["Se quitó la sede de las opciones disponibles."]
    ));
    await batch.commit();
    await loadSites();
    showMessage($("#app-message"), `Sede «${site.name}» eliminada.`);
  } catch (error) {
    showMessage($("#app-message"), friendlyError(error), true);
  }
});

$("#manage-sites-from-form").addEventListener("click", () => {
  returnToEditorAfterSiteSave = true;
  showView("sites");
});

$("#sidebar-toggle").addEventListener("click", () => {
  if (window.matchMedia("(max-width: 760px)").matches) {
    appPanel.classList.toggle("mobile-sidebar-open");
  } else {
    const collapsed = appPanel.classList.toggle("sidebar-collapsed");
    $("#sidebar-toggle").setAttribute("aria-label", collapsed ? "Expandir menú" : "Contraer menú");
    $("#sidebar-toggle").title = collapsed ? "Expandir menú" : "Contraer menú";
  }
});

$("#mobile-menu-toggle").addEventListener("click", () => {
  appPanel.classList.add("mobile-sidebar-open");
  $("#mobile-menu-toggle").setAttribute("aria-expanded", "true");
});
$("#sidebar-overlay").addEventListener("click", closeMobileSidebar);

function closeMobileSidebar() {
  appPanel.classList.remove("mobile-sidebar-open");
  $("#mobile-menu-toggle").setAttribute("aria-expanded", "false");
}
