import { db } from "./firebase.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { iconSvg } from "./icons.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const root = $("#public-content");
const params = new URLSearchParams(location.search);
const slug = params.get("slug");
const calculatorItems = new Map();
const calculatorSelection = new Map();
const COMMERCIAL_GUIDES = new Set(["cucuta.html", "ocana.html"]);
const publicSearchText = new WeakMap();
const publicHighlightTerm = new WeakMap();
const publicSectionItemCache = new WeakMap();
let searchResults = [];
let currentSearchResultIndex = -1;
let searchNavigationPending = false;
const currencyFormatter = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 2
});
let calculatorColumns = ["Tarifa"];
let searchFrame = 0;
let sectionTransitioning = false;
const legacyIcons = { "▦": "grid", "＋": "stethoscope", "◇": "package", "⚕": "flask", "◷": "clock", "✦": "sparkles" };
const sectionIcon = (value) => legacyIcons[value] || value || "grid";
function guideFileForSiteName(name) {
  const normalized = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  if (normalized.includes("cucuta")) return "cucuta.html";
  if (normalized.includes("ocana")) return "ocana.html";
  return "";
}
const formatPrice = (value) => {
  if (value === null || value === undefined || String(value).trim() === "") return "—";
  if (String(value).trim().toUpperCase() === "N/A") return "N/A";
  return String(value);
};

function parsePrice(value) {
  const raw = String(value ?? "").trim();
  if (!raw || /^N\/?A$/i.test(raw)) return null;
  const currencyless = raw.replace(/\bCOP\b/gi, "");
  if (/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(currencyless)) return null;
  let numeric = currencyless.replace(/[^\d,.-]/g, "");
  const dot = numeric.lastIndexOf(".");
  const comma = numeric.lastIndexOf(",");
  let decimalSeparator = "";
  if (dot >= 0 && comma >= 0) decimalSeparator = dot > comma ? "." : ",";
  else if (dot >= 0 && numeric.length - dot - 1 <= 2) decimalSeparator = ".";
  else if (comma >= 0 && numeric.length - comma - 1 <= 2) decimalSeparator = ",";
  if (decimalSeparator === ",") numeric = numeric.replace(/\./g, "").replace(",", ".");
  else if (decimalSeparator === ".") numeric = numeric.replace(/,/g, "");
  else numeric = numeric.replace(/[.,]/g, "");
  const result = Number(numeric);
  return Number.isFinite(result) && result >= 0 ? result : null;
}

function formatCurrency(value) {
  return currencyFormatter.format(value);
}

function displayPrice(value) {
  const numeric = parsePrice(value);
  return numeric === null ? formatPrice(value) : formatCurrency(numeric);
}

async function loadPublicPortfolio() {
  if (!slug) {
    showError("Enlace incompleto", "Falta el identificador del portafolio. Usa el enlace completo que aparece después de publicarlo.");
    return;
  }
  try {
    const snapshot = await getDoc(doc(db, "publicPortfolios", slug));
    if (!snapshot.exists()) {
      showError(
        "Esta publicación todavía no existe",
        "Abre el portafolio en el panel y pulsa «Publicar versión». Esto crea la publicación y conserva el mismo enlace."
      );
      return;
    }
    const data = snapshot.data();
    if (!data.isPublished) {
      showError("Portafolio no publicado", "Abre el portafolio en el panel y pulsa «Publicar versión» para habilitar este enlace.");
      return;
    }
    const shouldIncludeGuide = data.includeGuide === true
      || (data.includeGuide === undefined && Boolean(guideFileForSiteName(data.site)));
    if (shouldIncludeGuide) {
      const guideFile = COMMERCIAL_GUIDES.has(data.guideFile) ? data.guideFile : guideFileForSiteName(data.site);
      if (!COMMERCIAL_GUIDES.has(guideFile)) {
        showError("Guía comercial no configurada", "El administrador debe asignar una guía a la sede o desactivar la guía comercial antes de publicar.");
        return;
      }
      const publicData = { ...data, guideFile };
      if (params.get("view") === "portfolio") {
        renderPortfolio(root, publicData);
        return;
      }
      showPublicEntry(publicData);
      return;
    }
    renderPortfolio(root, data);
  } catch (error) {
    const message = error.code === "permission-denied"
      ? "Firestore rechazó la lectura pública. Publica el archivo firestore.rules actualizado en Firebase Console → Firestore Database → Rules."
      : error.code === "unavailable" || error.code === "network-request-failed"
        ? "No se pudo conectar con Firebase. Comprueba la conexión e inténtalo de nuevo."
        : "Verifica que la configuración Firebase y las reglas de Firestore estén publicadas.";
    showError("No fue posible cargar el portafolio", message, error.code);
  }
}

function showError(title, message, code = "") {
  root.innerHTML = `<section class="error-card"><span class="eyebrow">PORTAFOLIOS PROGIPS</span><h1>${safe(title)}</h1><p class="muted">${safe(message)}</p>${code ? `<small class="error-code">Código: ${safe(code)}</small>` : ""}<button id="retry-public" class="button button-secondary" type="button">Volver a intentar</button></section>`;
}

function showPublicEntry(data) {
  document.title = `${data.name} | PORTAFOLIOS PROGIPS`;
  document.documentElement.style.setProperty("--brand", data.color || "#639a33");
  root.innerHTML = `<section class="public-entry-screen"><span class="eyebrow">PORTAFOLIO COMPARTIDO</span><h1>${safe(data.name)}</h1><p>Elige qué información deseas consultar.</p><div class="public-entry-options"><a class="public-entry-option" href="${data.guideFile}?slug=${encodeURIComponent(data.slug || slug)}"><span class="public-entry-icon">${iconSvg("document")}</span><span><strong>Guía comercial</strong><small>${safe(data.site)} · Vinculación y facturación</small></span><span class="public-entry-arrow" aria-hidden="true">→</span></a><a class="public-entry-option" href="public.html?slug=${encodeURIComponent(data.slug || slug)}&amp;view=portfolio"><span class="public-entry-icon">${iconSvg("grid")}</span><span><strong>Portafolio de servicios</strong><small>Servicios, horarios y tarifas</small></span><span class="public-entry-arrow" aria-hidden="true">→</span></a></div></section>`;
}

function renderPortfolio(root, data) {
  if (searchFrame) cancelAnimationFrame(searchFrame);
  searchFrame = 0;
  searchResults = [];
  currentSearchResultIndex = -1;
  searchNavigationPending = false;
  document.title = `${data.name} | PORTAFOLIOS PROGIPS`;
  document.documentElement.style.setProperty("--brand", data.color || "#639a33");
  const logo = `<img class="public-logo" src="img/LOGOIPS.png" alt="Progresando en Salud">`;
  calculatorColumns = Array.isArray(data.columns) && data.columns.length ? data.columns : ["Tarifa"];
  calculatorItems.clear();
  calculatorSelection.clear();
  const latestAdjustment = data.priceAdjustments?.[data.priceAdjustments.length - 1];
  const appliedDate = latestAdjustment?.appliedAt ? new Date(latestAdjustment.appliedAt).toLocaleDateString("es-CO") : "";
  const ipcNote = latestAdjustment
    ? `<aside class="public-ipc-note"><span class="icon-box">${iconSvg("activity")}</span><div><strong>Tarifas ajustadas por IPC</strong><p>${safe(latestAdjustment.percent)}% · ${safe(latestAdjustment.period)} ${safe(latestAdjustment.year)}${appliedDate ? ` · Aplicado el ${safe(appliedDate)}` : ""}</p></div></aside>`
    : "";
  const sections = (data.sections || []).map((section, index) => {
    const items = (section.items || []).map((item, itemIndex) => {
      const calcId = `${section.id || index}-${item.id || itemIndex}`;
      calculatorItems.set(calcId, { name: item.name || "Servicio", prices: item.prices || {} });
      const prices = Object.entries(item.prices || {}).map(([column, value]) => `<div class="public-price"><span>${safe(column)}</span><strong>${safe(displayPrice(value))}</strong></div>`).join("");
      const components = item.components?.length ? item.components : (item.list || []).map((name) => ({ name }));
      const componentItems = components.map((component) => `<li><strong>${safe(component.name)}</strong>${component.description ? `<p>${safe(component.description)}</p>` : ""}${component.schedule ? `<p><span class="schedule-label">Horario:</span> ${safe(component.schedule)}</p>` : ""}</li>`).join("");
      const ListTag = item.listStyle === "number" ? "ol" : "ul";
      const list = componentItems ? `<${ListTag} class="public-list">${componentItems}</${ListTag}>` : "";
      return `<article class="public-item"><div class="public-item-main"><h3>${safe(item.name)}</h3>${item.description ? `<p>${safe(item.description)}</p>` : ""}${item.schedule ? `<p><strong>Horario / indicaciones:</strong> ${safe(item.schedule)}</p>` : ""}${list}</div><aside class="public-item-aside">${prices ? `<div class="public-prices">${prices}</div>` : '<div class="public-price-empty">Tarifa pendiente</div>'}<button class="calc-add-button" type="button" data-calc-add="${safe(calcId)}">Agregar al cálculo</button></aside></article>`;
    }).join("");
    const itemCount = section.items?.length || 0;
    const sectionNumber = String(index + 1).padStart(2, "0");
    const icon = iconSvg(sectionIcon(section.icon));
    return `<details class="public-section" data-public-section>
      <summary class="public-section-title">
        <span class="icon-box">${icon}</span>
        <span class="public-section-heading">
          <small class="public-section-kicker">SECCIÓN ${sectionNumber}</small>
          <strong>${safe(section.name)}</strong>
          <small class="public-section-count">${itemCount} ${itemCount === 1 ? "servicio" : "servicios"} disponibles</small>
        </span>
        <span class="public-section-chevron" aria-hidden="true"></span>
      </summary>
      <div class="public-section-items">
        <div class="public-items-heading">
          <span class="public-items-mark" aria-hidden="true">${icon}</span>
          <div><small>CONTENIDO DE LA SECCIÓN</small><strong>${itemCount} ${itemCount === 1 ? "opción disponible" : "opciones disponibles"}</strong></div>
        </div>
        <div class="public-items-grid">${items || '<p class="public-section-empty">Aún no hay servicios en esta sección.</p>'}</div>
      </div>
    </details>`;
  }).join("");
  const calculator = `<aside id="calc-widget" class="calc-widget" aria-label="Calculadora de tarifas"><button id="calc-toggle" class="calc-launch" type="button" aria-expanded="false" aria-controls="calc-panel" aria-label="Abrir calculadora de tarifas"><span class="calc-launch-icon">${iconSvg("calculator")}</span><span class="calc-launch-copy"><strong>Arma tu estimado</strong><small><span id="calc-count">0</span> servicios seleccionados</small></span><strong id="calc-mini-total" class="calc-mini-total">${formatCurrency(0)}</strong><span id="calc-badge" class="calc-launch-badge">0</span></button><section id="calc-panel" class="calc-panel hidden" aria-label="Resumen de tu estimado"><header class="calc-panel-head"><div><span class="eyebrow">TU SELECCIÓN</span><h2>Estimado de servicios</h2></div><button id="calc-close" class="calc-close" type="button" aria-label="Cerrar calculadora">×</button></header><label id="calc-column-field" class="calc-column-field">Modalidad de tarifa<select id="calc-column-select">${calculatorColumns.map((column) => `<option value="${safe(column)}">${safe(column)}</option>`).join("")}</select></label><ul id="calc-lines" class="calc-lines"></ul><div class="calc-total-row"><span>Total estimado</span><strong id="calc-total">${formatCurrency(0)}</strong></div><p class="calc-disclaimer">Cálculo orientativo. Confirma la tarifa y disponibilidad con nuestro equipo.</p><button id="calc-clear" class="calc-clear" type="button">Vaciar selección</button></section></aside>`;
  const portfolioLink = `public.html?slug=${encodeURIComponent(data.slug || slug)}&view=portfolio`;
  const guideLink = data.includeGuide !== false && COMMERCIAL_GUIDES.has(data.guideFile)
    ? `<nav class="public-view-switcher" aria-label="Cambiar entre guía y portafolio"><a href="${data.guideFile}?slug=${encodeURIComponent(data.slug || slug)}">Guía comercial</a><a href="${portfolioLink}" aria-current="page">Portafolio</a></nav>`
    : "";
  root.innerHTML = `${guideLink}<header class="public-cover"><div class="public-cover-copy"><span class="public-kicker">PORTAFOLIO DE SERVICIOS</span><h1>${safe(data.name)}</h1>${data.description ? `<p>${safe(data.description)}</p>` : ""}<div class="public-meta"><span>${safe(data.site)}</span><span>${safe(data.category)}</span><span>Vigencia ${safe(data.year)}</span></div></div><div class="public-logo-wrap">${logo}</div></header>${ipcNote}<section class="public-catalog"><div class="public-catalog-heading"><div><span class="eyebrow">EXPLORA EL PORTAFOLIO</span><h2>Servicios y tarifas</h2><p class="muted">Abre una categoría para ver sus servicios, horarios y precios.</p></div></div><label class="public-search"><span class="sr-only">Buscar servicio</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="public-search" type="search" placeholder="Buscar servicio o examen"><small id="public-result-count"></small></label><div id="public-sections">${sections || '<section class="error-card"><p>Este portafolio no tiene secciones publicadas.</p></section>'}</div><p id="public-no-results" class="public-no-results hidden">No encontramos servicios con esa búsqueda.</p></section>${calculator}`;
  const searchLabel = $("#public-search").closest(".public-search");
  const searchBox = document.createElement("div");
  searchBox.className = "public-search";
  const searchIcon = searchLabel.querySelector("svg");
  const searchInputLabel = document.createElement("label");
  searchInputLabel.className = "sr-only";
  searchInputLabel.htmlFor = "public-search";
  searchInputLabel.textContent = "Buscar servicio";
  const searchNavigation = document.createElement("div");
  searchNavigation.className = "public-search-navigation";
  searchNavigation.setAttribute("role", "group");
  searchNavigation.setAttribute("aria-label", "Navegar por los resultados");
  searchNavigation.innerHTML = '<button id="public-search-prev" class="public-search-arrow" type="button" data-search-step="-1" aria-label="Resultado anterior" title="Resultado anterior" disabled>↑</button><span id="public-search-position" class="public-search-position" aria-live="polite">0 / 0</span><button id="public-search-next" class="public-search-arrow" type="button" data-search-step="1" aria-label="Resultado siguiente" title="Resultado siguiente" disabled>↓</button>';
  searchBox.append(searchIcon, searchInputLabel, $("#public-search"), $("#public-result-count"), searchNavigation);
  searchLabel.replaceWith(searchBox);
  $$("[data-public-section]", root).forEach((section) => {
    const items = $$(".public-item", section);
    publicSectionItemCache.set(section, items);
    items.forEach((item) => publicSearchText.set(item, item.textContent.toLocaleLowerCase("es")));
  });
  if (calculatorColumns.length < 2) $("#calc-column-field").classList.add("hidden");
  renderCalculator();
}

function setCalculatorOpen(open) {
  const panel = $("#calc-panel");
  const toggle = $("#calc-toggle");
  const widget = $("#calc-widget");
  if (open) {
    panel.classList.remove("hidden", "is-closing");
    widget.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
    return;
  }
  if (panel.classList.contains("hidden") || panel.classList.contains("is-closing")) return;
  panel.classList.add("is-closing");
  const finishClose = (event) => {
    if (event.target !== panel) return;
    panel.removeEventListener("animationend", finishClose);
    panel.classList.add("hidden");
    panel.classList.remove("is-closing");
    widget.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
  };
  panel.addEventListener("animationend", finishClose);
}

function getPublicSections() {
  return $$("#public-sections > [data-public-section]");
}

function getSectionPositions(sections) {
  return new Map(sections.map((section) => [section, section.getBoundingClientRect()]));
}

function waitForPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function animateSectionReflow(sections, initialPositions) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  const animations = [];
  sections.forEach((section) => {
    if (typeof section.animate !== "function") return;
    const first = initialPositions.get(section);
    const last = section.getBoundingClientRect();
    if (!first) return;
    const deltaX = first.left - last.left;
    const deltaY = first.top - last.top;
    if (Math.abs(deltaX) < 1 && Math.abs(deltaY) < 1) return;
    const computedTransform = getComputedStyle(section).transform;
    const baseTransform = computedTransform === "none" ? "" : ` ${computedTransform}`;
    const finalTransform = computedTransform === "none" ? "translate(0, 0)" : computedTransform;
    const startTransform = `translate(${deltaX}px, ${deltaY}px)${baseTransform}`;
    const keyframes = [
      { transform: startTransform, offset: 0 },
      ...(section.classList.contains("is-flying")
        ? [{ transform: `translate(${deltaX * 0.55}px, ${deltaY * 0.55 - 34}px)${baseTransform}`, offset: 0.55 }]
        : []),
      { transform: finalTransform, offset: 1 }
    ];
    animations.push(section.animate(keyframes, {
      duration: 560,
      easing: "cubic-bezier(0.45, 0, 0.55, 1)"
    }).finished);
  });
  return Promise.all(animations).then(() => undefined);
}

async function moveSectionToEndAndOpen(section) {
  const sections = getPublicSections();
  const initialPositions = getSectionPositions(sections);
  section.classList.add("is-moving-to-end", "is-flying");
  section.setAttribute("aria-busy", "true");
  try {
    await animateSectionReflow(sections, initialPositions);
    section.open = true;
  } finally {
    section.classList.remove("is-moving-to-end", "is-flying");
    section.removeAttribute("aria-busy");
  }
}

async function closeSectionAndReturn(section) {
  const content = section.querySelector(".public-section-items");
  const canAnimate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    && typeof content?.animate === "function";
  const contentStyle = content ? getComputedStyle(content) : null;
  const contentAnimation = canAnimate
    ? content.animate([
      {
        height: `${content.getBoundingClientRect().height}px`,
        paddingTop: contentStyle.paddingTop,
        paddingBottom: contentStyle.paddingBottom,
        opacity: 1,
        transform: "translateY(0)",
        overflow: "clip",
        boxSizing: "border-box"
      },
      {
        height: "0px",
        paddingTop: "0px",
        paddingBottom: "0px",
        opacity: 0,
        transform: "translateY(-7px)",
        overflow: "clip",
        boxSizing: "border-box"
      }
    ], { duration: 360, easing: "cubic-bezier(0.45, 0, 0.55, 1)", fill: "both" })
    : null;
  section.setAttribute("aria-busy", "true");
  try {
    if (contentAnimation) await contentAnimation.finished;
    section.classList.add("is-moving-to-end");
    section.open = false;
    await waitForPaint();
    const positionBeforeReturn = new Map([[section, section.getBoundingClientRect()]]);
    section.classList.add("is-flying");
    section.classList.remove("is-moving-to-end");
    await animateSectionReflow([section], positionBeforeReturn);
  } finally {
    contentAnimation?.cancel();
    section.classList.remove("is-moving-to-end", "is-flying");
    section.removeAttribute("aria-busy");
  }
}

async function togglePublicSection(section) {
  if (sectionTransitioning) return;
  sectionTransitioning = true;
  updateSearchNavigationControls();
  try {
    if (section.open) {
      await closeSectionAndReturn(section);
      return;
    }
    for (const other of getPublicSections()) {
      if (other !== section && other.open) await closeSectionAndReturn(other);
    }
    await moveSectionToEndAndOpen(section);
  } finally {
    sectionTransitioning = false;
    updateSearchNavigationControls();
  }
}

function renderCalculator() {
  const column = $("#calc-column-select")?.value || calculatorColumns[0];
  const lines = [...calculatorSelection.entries()];
  const units = lines.reduce((total, [, quantity]) => total + quantity, 0);
  const total = lines.reduce((sum, [id, quantity]) => {
    const price = parsePrice(calculatorItems.get(id)?.prices?.[column]);
    return sum + (price === null ? 0 : price * quantity);
  }, 0);
  $("#calc-count").textContent = String(units);
  $("#calc-badge").textContent = String(units);
  $("#calc-mini-total").textContent = formatCurrency(total);
  $("#calc-total").textContent = formatCurrency(total);
  $("#calc-lines").innerHTML = lines.length
    ? lines.map(([id, quantity]) => {
      const item = calculatorItems.get(id);
      const price = parsePrice(item?.prices?.[column]);
      const subtotal = price === null ? "Sin tarifa numérica" : formatCurrency(price * quantity);
      return `<li class="calc-line"><div class="calc-line-copy"><strong>${safe(item?.name || "Servicio")}</strong><small>${price === null ? subtotal : `${quantity} × ${formatCurrency(price)}`}</small></div><div class="calc-quantity"><button type="button" data-calc-step="-1" data-calc-id="${safe(id)}" aria-label="Quitar una unidad">−</button><span>${quantity}</span><button type="button" data-calc-step="1" data-calc-id="${safe(id)}" aria-label="Agregar una unidad"${price === null ? " disabled" : ""}>+</button></div><strong class="calc-line-subtotal">${subtotal}</strong></li>`;
    }).join("")
    : '<li class="calc-empty">Agrega servicios desde el portafolio y aquí verás tu estimado.</li>';
  $$("#public-sections [data-calc-add]").forEach((button) => {
    const id = button.dataset.calcAdd;
    const quantity = calculatorSelection.get(id) || 0;
    const item = calculatorItems.get(id);
    const hasPrice = parsePrice(item?.prices?.[column]) !== null;
    button.disabled = !hasPrice;
    button.classList.toggle("is-selected", quantity > 0);
    button.textContent = hasPrice ? (quantity ? `Añadir otra (${quantity})` : "Agregar al cálculo") : "Tarifa no calculable";
  });
}

function updateSearchHighlight(item, term) {
  if (publicHighlightTerm.get(item) === term) return;
  $$(".public-search-highlight", item).forEach((mark) => {
    mark.replaceWith(document.createTextNode(mark.textContent));
  });
  item.normalize();
  publicHighlightTerm.set(item, term);
  if (!term) return;

  const matcher = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.parentElement.closest("button") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach((node) => {
    const text = node.textContent;
    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    let match;
    while ((match = matcher.exec(text))) {
      fragment.append(document.createTextNode(text.slice(lastIndex, match.index)));
      const mark = document.createElement("mark");
      mark.className = "public-search-highlight";
      mark.textContent = match[0];
      fragment.append(mark);
      lastIndex = matcher.lastIndex;
    }
    if (lastIndex === 0) return;
    fragment.append(document.createTextNode(text.slice(lastIndex)));
    node.replaceWith(fragment);
    matcher.lastIndex = 0;
  });
}

function updateSearchNavigationControls() {
  const disabled = searchResults.length < 2 || searchNavigationPending || sectionTransitioning;
  $("#public-search-prev").disabled = disabled;
  $("#public-search-next").disabled = disabled;
}

function showSearchResult(index, scroll = false) {
  $$(".public-item.is-search-current", root).forEach((item) => {
    item.classList.remove("is-search-current");
    item.removeAttribute("aria-current");
  });
  currentSearchResultIndex = index;
  const result = searchResults[index];
  $("#public-search-position").textContent = result ? `${index + 1} / ${searchResults.length}` : `0 / ${searchResults.length}`;
  updateSearchNavigationControls();
  if (!result) return;
  result.classList.add("is-search-current");
  result.setAttribute("aria-current", "true");
  if (scroll) {
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    result.scrollIntoView({ behavior, block: "center" });
  }
}

async function navigateSearchResult(step) {
  if (searchNavigationPending || sectionTransitioning || searchResults.length < 2) return;
  searchNavigationPending = true;
  const index = (currentSearchResultIndex + step + searchResults.length) % searchResults.length;
  const result = searchResults[index];
  showSearchResult(index);
  try {
    const section = result.closest("[data-public-section]");
    if (section && !section.open) await togglePublicSection(section);
    if (result.isConnected) {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      result.scrollIntoView({ behavior, block: "center" });
    }
  } finally {
    searchNavigationPending = false;
    updateSearchNavigationControls();
  }
}

root.addEventListener("input", (event) => {
  if (event.target.id !== "public-search") return;
  const searchInput = event.target;
  if (searchFrame) cancelAnimationFrame(searchFrame);
  searchFrame = requestAnimationFrame(() => {
    searchFrame = 0;
    const term = searchInput.value.trim().toLocaleLowerCase("es");
    let visibleCount = 0;
    const matches = [];
    $$("#public-sections [data-public-section]").forEach((section) => {
      const items = publicSectionItemCache.get(section) || $$(".public-item", section);
      let sectionMatches = 0;
      items.forEach((item) => {
        const visible = !term || publicSearchText.get(item).includes(term);
        item.hidden = !visible;
        updateSearchHighlight(item, term);
        if (visible) {
          sectionMatches += 1;
          matches.push(item);
        }
      });
      section.hidden = Boolean(term) && sectionMatches === 0;
      if (term && sectionMatches) section.open = true;
      visibleCount += sectionMatches;
    });
    searchResults = matches;
    $("#public-result-count").textContent = `${visibleCount} ${visibleCount === 1 ? "resultado" : "resultados"}`;
    $("#public-no-results").classList.toggle("hidden", !term || visibleCount > 0);
    showSearchResult(matches.length ? 0 : -1);
  });
});
root.addEventListener("change", (event) => {
  if (event.target.id === "calc-column-select") renderCalculator();
});
root.addEventListener("click", (event) => {
  const searchStep = event.target.closest("[data-search-step]");
  if (searchStep) {
    void navigateSearchResult(Number(searchStep.dataset.searchStep));
    return;
  }
  const sectionSummary = event.target.closest(".public-section-title");
  if (sectionSummary) {
    event.preventDefault();
    void togglePublicSection(sectionSummary.parentElement);
    return;
  }
  if (event.target.closest("#retry-public")) {
    loadPublicPortfolio();
    return;
  }
  if (event.target.closest("#calc-toggle")) {
    setCalculatorOpen($("#calc-panel").classList.contains("hidden"));
    return;
  }
  if (event.target.closest("#calc-close")) {
    setCalculatorOpen(false);
    return;
  }
  if (event.target.closest("#calc-clear")) {
    calculatorSelection.clear();
    renderCalculator();
    return;
  }
  const step = event.target.closest("[data-calc-step]");
  if (step) {
    const id = step.dataset.calcId;
    if (Number(step.dataset.calcStep) > 0 && parsePrice(calculatorItems.get(id)?.prices?.[$("#calc-column-select").value]) === null) return;
    const current = calculatorSelection.get(id) || 0;
    const next = current + Number(step.dataset.calcStep);
    if (next <= 0) calculatorSelection.delete(id);
    else calculatorSelection.set(id, next);
    renderCalculator();
    return;
  }
  const add = event.target.closest("[data-calc-add]");
  if (add && !add.disabled) {
    const id = add.dataset.calcAdd;
    calculatorSelection.set(id, (calculatorSelection.get(id) || 0) + 1);
    renderCalculator();
  }
});
loadPublicPortfolio();
