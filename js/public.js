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
let calculatorColumnLabels = new Map();
let searchFrame = 0;
let sectionTransitioning = false;
let calculatorDrag = null;
let suppressCalculatorClick = false;
const legacyIcons = { "▦": "grid", "＋": "stethoscope", "◇": "package", "⚕": "flask", "◷": "clock", "✦": "sparkles" };
const sectionIcon = (value) => legacyIcons[value] || value || "grid";
const formatPrice = (value) => {
  if (value === null || value === undefined || String(value).trim() === "") return "—";
  if (String(value).trim().toUpperCase() === "N/A") return "N/A";
  return String(value);
};

const PORTFOLIO_SITES = ["Cúcuta", "Ocaña"];

function canonicalPortfolioSite(name) {
  const normalized = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  if (normalized.includes("ocana")) return "Ocaña";
  if (normalized.includes("cucuta")) return "Cúcuta";
  return "";
}

function resolveSitePrices(sitePrices, legacyPrices, legacySite) {
  const result = Object.fromEntries(PORTFOLIO_SITES.map((site) => [site, {}]));
  if (sitePrices && typeof sitePrices === "object" && Object.keys(sitePrices).length) {
    PORTFOLIO_SITES.forEach((site) => {
      result[site] = { ...(sitePrices[site] || {}) };
    });
    return result;
  }
  const oldSite = canonicalPortfolioSite(legacySite);
  if (oldSite) result[oldSite] = { ...(legacyPrices || {}) };
  return result;
}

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

function isTextTariff(value) {
  const raw = String(value ?? "").trim();
  return Boolean(raw && !/^N\/?A$/i.test(raw) && parsePrice(raw) === null);
}

function renderSitePriceCell(site, sitePrices, itemId, itemName, parentName = "", whatsappNumber = "", portfolioName = "", year = "") {
  const siteItemId = `${itemId}::${site}`;
  const prices = sitePrices[site] || {};
  const whatsappDigits = String(whatsappNumber).replace(/\D/g, "");
  calculatorItems.set(siteItemId, {
    name: itemName,
    parentName,
    isAdditional: Boolean(parentName),
    site,
    prices
  });
  const values = Object.entries(prices)
    .filter(([, value]) => value !== "" && value !== null && value !== undefined)
    .map(([column, value]) => {
      const needsInquiry = whatsappDigits.length >= 8 && isTextTariff(value);
      const message = `Hola, quisiera consultar la tarifa del servicio "${itemName}"${parentName ? ` (adicional de ${parentName})` : ""}, sede ${site}, del portafolio "${portfolioName}"${year ? ` con vigencia ${year}` : ""}. La tarifa aparece como "${String(value).trim()}".`;
      const inquiryLink = needsInquiry
        ? `<a class="public-whatsapp-link" href="https://wa.me/${whatsappDigits}?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer" aria-label="Consultar por WhatsApp la tarifa de ${safe(itemName)} para ${safe(site)}" title="Consultar esta tarifa por WhatsApp"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884"/></svg></a>`
        : "";
      return `<div class="public-price"><span>${safe(column)}</span><div class="public-price-value"><strong>${safe(displayPrice(value))}</strong>${inquiryLink}</div></div>`;
    })
    .join("");
  return `<div class="public-site-price" role="cell"><div class="public-prices">${values || '<div class="public-price-empty">Tarifa pendiente</div>'}</div><button class="calc-add-button" type="button" data-calc-add="${safe(siteItemId)}">Agregar ${safe(site)}</button></div>`;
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
    if (data.isArchived === true) {
      showError("Portafolio archivado", "Este portafolio está temporalmente fuera de servicio. Contacta al equipo para consultar su disponibilidad.");
      return;
    }
    renderPortfolio(root, data);
  } catch (error) {
    const message = error.code === "permission-denied"
      ? "Este portafolio está archivado temporalmente o el enlace no está disponible. Si lo archivaste, puedes restaurarlo desde el panel administrativo."
      : error.code === "unavailable" || error.code === "network-request-failed"
        ? "No se pudo conectar con Firebase. Comprueba la conexión e inténtalo de nuevo."
        : "Verifica que la configuración Firebase y las reglas de Firestore estén publicadas.";
    showError("No fue posible cargar el portafolio", message, error.code);
  }
}

function showError(title, message, code = "") {
  root.innerHTML = `<section class="error-card"><span class="eyebrow">PORTAFOLIOS PROGIPS</span><h1>${safe(title)}</h1><p class="muted">${safe(message)}</p>${code ? `<small class="error-code">Código: ${safe(code)}</small>` : ""}<button id="retry-public" class="button button-secondary" type="button">Volver a intentar</button></section>`;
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
  const tariffColumns = Array.isArray(data.columns) && data.columns.length ? data.columns : ["Tarifa"];
  calculatorColumns = tariffColumns;
  calculatorColumnLabels = new Map();
  tariffColumns.forEach((column) => calculatorColumnLabels.set(column, column));
  calculatorItems.clear();
  calculatorSelection.clear();
  const latestAdjustment = data.priceAdjustments?.[data.priceAdjustments.length - 1];
  const appliedDate = latestAdjustment?.appliedAt ? new Date(latestAdjustment.appliedAt).toLocaleDateString("es-CO") : "";
  const ipcNote = latestAdjustment
    ? `<aside class="public-ipc-note"><span class="icon-box">${iconSvg("activity")}</span><div><strong>Tarifas ajustadas por IPC</strong><p>${safe(latestAdjustment.percent)}% · ${safe(latestAdjustment.period)} ${safe(latestAdjustment.year)}${appliedDate ? ` · Aplicado el ${safe(appliedDate)}` : ""}</p></div></aside>`
    : "";
  const sections = (data.sections || []).map((section, index) => {
    const items = (section.items || []).map((item, itemIndex) => {
      const calcId = `service-${section.id || index}-${item.id || itemIndex}`;
      const itemSitePrices = resolveSitePrices(item.sitePrices, item.prices, data.site);
      const prices = PORTFOLIO_SITES.map((site) => renderSitePriceCell(
        site, itemSitePrices, calcId, item.name || "Servicio", "", data.whatsappNumber, data.name, data.year
      )).join("");
      const components = item.components?.length ? item.components : (item.list || []).map((name) => ({ name }));
      const componentItems = components.map((component) => {
        const subcomponents = (component.subcomponents || []).map((subcomponent) =>
          `<li><strong>${safe(subcomponent.name)}</strong>${subcomponent.description ? `<p>${safe(subcomponent.description)}</p>` : ""}${subcomponent.schedule ? `<p><span class="schedule-label">Horario:</span> ${safe(subcomponent.schedule)}</p>` : ""}</li>`
        ).join("");
        return `<li class="public-component"><strong>${safe(component.name)}${subcomponents ? ":" : ""}</strong>${component.description ? `<p>${safe(component.description)}</p>` : ""}${component.schedule ? `<p><span class="schedule-label">Horario:</span> ${safe(component.schedule)}</p>` : ""}${subcomponents ? `<ul class="public-subcomponent-list">${subcomponents}</ul>` : ""}</li>`;
      }).join("");
      const ListTag = item.listStyle === "number" ? "ol" : "ul";
      const list = componentItems ? `<${ListTag} class="public-list">${componentItems}</${ListTag}>` : "";
      const subServices = (item.subServices || []).map((subService, subServiceIndex) => {
        const subServiceId = `additional-${section.id || index}-${item.id || itemIndex}-${subService.id || subServiceIndex}`;
        const subServiceSitePrices = resolveSitePrices(subService.sitePrices, subService.prices, data.site);
        const subServicePrices = PORTFOLIO_SITES.map((site) => renderSitePriceCell(
          site,
          subServiceSitePrices,
          subServiceId,
          subService.name || "Adicional",
          item.name || "Servicio",
          data.whatsappNumber,
          data.name,
          data.year
        )).join("");
        return `<article class="public-related-service" role="row"><div class="public-related-service-name" role="cell"><span class="public-additional-label">Adicional</span><strong>${safe(subService.name || "Adicional")}</strong>${subService.description ? `<p>${safe(subService.description)}</p>` : ""}</div>${subServicePrices}</article>`;
      }).join("");
      const detailContent = `${item.description ? `<p>${safe(item.description)}</p>` : ""}${item.schedule ? `<p><strong>Horario:</strong> ${safe(item.schedule)}</p>` : ""}`;
      const infoId = `public-info-${section.id || index}-${item.id || itemIndex}`;
      const infoButton = `<button class="public-info-button" type="button" data-info-trigger="${safe(infoId)}" aria-controls="${safe(infoId)}" aria-expanded="false" aria-label="Ver indicaciones de ${safe(item.name)}" title="Ver indicaciones">i</button>`;
      const details = `<div id="${safe(infoId)}" class="public-info-popover" popover="auto" data-public-info-popover><header><strong>Indicaciones</strong><button type="button" class="public-info-close" data-info-close="${safe(infoId)}" aria-label="Cerrar indicaciones">×</button></header><div>${detailContent || "<p>No hay indicaciones registradas.</p>"}</div></div>`;
      const serviceName = `${safe(item.name)}${components.length || subServices ? ":" : ""}`;
      const relatedContent = subServices
        ? `<section class="public-related-services" role="cell" aria-label="Adicionales de ${safe(item.name)}"><header><strong>Adicionales de ${safe(item.name)}</strong><small>Tarifas independientes; agrega cada sede por separado.</small></header><div class="public-related-table" role="table"><div class="public-related-table-header" role="row"><span role="columnheader">Adicional</span><span role="columnheader">Cúcuta</span><span role="columnheader">Ocaña</span></div><div role="rowgroup">${subServices}</div></div></section>`
        : "";
      const serviceRow = `<article class="public-item" role="row"><div class="public-item-main" role="cell"><div class="public-item-title"><h3>${serviceName}</h3>${infoButton}</div>${list}${details}</div>${prices}${relatedContent}</article>`;
      return serviceRow;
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
        <div class="public-price-table" role="table" aria-label="Servicios y tarifas por sede">
          <div class="public-price-table-header" role="row"><span role="columnheader">Servicio o examen</span><span role="columnheader">Cúcuta</span><span role="columnheader">Ocaña</span></div>
          <div class="public-price-table-body" role="rowgroup">${items || '<p class="public-section-empty">Aún no hay servicios en esta sección.</p>'}</div>
        </div>
      </div>
    </details>`;
  }).join("");
  const calculator = `<aside id="calc-widget" class="calc-widget" aria-label="Calculadora de tarifas"><button id="calc-toggle" class="calc-launch" type="button" title="Arrastra para mover la calculadora" aria-expanded="false" aria-controls="calc-panel" aria-label="Abrir calculadora de tarifas"><span class="calc-launch-icon">${iconSvg("calculator")}</span><span class="calc-launch-copy"><strong>Arma tu estimado</strong><small><span id="calc-count">0</span> servicios seleccionados</small></span><strong id="calc-mini-total" class="calc-mini-total">Dos sedes</strong><span id="calc-badge" class="calc-launch-badge">0</span></button><section id="calc-panel" class="calc-panel hidden" aria-label="Resumen de tu estimado"><header class="calc-panel-head" title="Arrastra para mover la calculadora"><div><span class="eyebrow">TU SELECCIÓN</span><h2>Estimado de servicios</h2></div><button id="calc-close" class="calc-close" type="button" aria-label="Minimizar calculadora">×</button></header><label id="calc-column-field" class="calc-column-field">Modalidad de tarifa<select id="calc-column-select">${calculatorColumns.map((column) => `<option value="${safe(column)}">${safe(calculatorColumnLabels.get(column))}</option>`).join("")}</select></label><ul id="calc-lines" class="calc-lines"></ul><div class="calc-totals"><div><span>Cúcuta</span><strong id="calc-total-cucuta">${formatCurrency(0)}</strong></div><div><span>Ocaña</span><strong id="calc-total-ocana">${formatCurrency(0)}</strong></div></div><p class="calc-disclaimer">Estimado independiente para cada sede. Confirma tarifas y disponibilidad con nuestro equipo.</p><button id="calc-clear" class="calc-clear" type="button">Vaciar selección</button></section></aside>`;
  const portfolioLink = `public.html?slug=${encodeURIComponent(data.slug || slug)}&view=portfolio`;
  const guideLink = data.includeGuide !== false
    ? `<nav class="public-view-switcher" aria-label="Acceso a la guía comercial"><a class="public-guide-link" href="opcion.html?slug=${encodeURIComponent(data.slug || slug)}"><span class="public-guide-icon">${iconSvg("document")}</span><span><strong>Consultar guía comercial</strong><small>Elige la sede: Cúcuta u Ocaña</small></span><span aria-hidden="true">→</span></a></nav>`
    : "";
  root.innerHTML = `${guideLink}<header class="public-cover"><div class="public-cover-copy"><span class="public-kicker">PORTAFOLIO DE SERVICIOS</span><h1>${safe(data.name)}</h1>${data.description ? `<p>${safe(data.description)}</p>` : ""}<div class="public-meta"><span>Cúcuta</span><span>Ocaña</span><span>${safe(data.category)}</span><span>Vigencia ${safe(data.year)}</span></div></div><div class="public-logo-wrap">${logo}</div></header>${ipcNote}<section class="public-catalog"><div class="public-catalog-heading"><div><span class="eyebrow">EXPLORA EL PORTAFOLIO</span><h2>Servicios y tarifas</h2><p class="muted">Las tarifas se muestran por separado para Cúcuta y Ocaña.</p></div></div><label class="public-search"><span class="sr-only">Buscar servicio</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="public-search" type="search" placeholder="Buscar servicio o examen"><small id="public-result-count"></small></label><div id="public-sections">${sections || '<section class="error-card"><p>Este portafolio no tiene secciones publicadas.</p></section>'}</div><p id="public-no-results" class="public-no-results hidden">No encontramos servicios con esa búsqueda.</p></section>${calculator}`;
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
  $$("[data-public-info-popover]", root).forEach((popover) => {
    const trigger = $$("[data-info-trigger]", root).find((button) => button.dataset.infoTrigger === popover.id);
    const closeButton = $$("[data-info-close]", popover)[0];
    let closeTimer = 0;
    const cancelClose = () => window.clearTimeout(closeTimer);
    const queueClose = () => {
      cancelClose();
      closeTimer = window.setTimeout(() => {
        if (!trigger?.matches(":hover") && !popover.matches(":hover") && !popover.contains(document.activeElement)) {
          if (trigger) closePublicInfoPopover(trigger, popover);
        }
      }, 220);
    };
    popover.addEventListener("toggle", () => {
      const isOpen = popover.matches(":popover-open");
      trigger?.setAttribute("aria-expanded", String(isOpen));
      if (isOpen && trigger) requestAnimationFrame(() => positionPublicInfoPopover(trigger, popover));
    });
    trigger?.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      cancelClose();
      openPublicInfoPopover(trigger, popover);
    });
    trigger?.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse" || event.pointerType === "pen") queueClose();
    });
    trigger?.addEventListener("focus", () => openPublicInfoPopover(trigger, popover));
    trigger?.addEventListener("click", (event) => {
      event.preventDefault();
      openPublicInfoPopover(trigger, popover);
    });
    popover.addEventListener("pointerenter", cancelClose);
    popover.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse" || event.pointerType === "pen") queueClose();
    });
    closeButton?.addEventListener("click", () => closePublicInfoPopover(trigger, popover));
  });
  $$("[data-public-section]", root).forEach((section) => {
    const items = $$(".public-item", section);
    publicSectionItemCache.set(section, items);
    items.forEach((item) => publicSearchText.set(item, item.textContent.toLocaleLowerCase("es")));
  });
  $("#calc-widget").addEventListener("pointerdown", beginCalculatorDrag);
  $("#calc-widget").addEventListener("pointermove", moveCalculatorDrag);
  $("#calc-widget").addEventListener("pointerup", endCalculatorDrag);
  $("#calc-widget").addEventListener("pointercancel", endCalculatorDrag);
  window.addEventListener("resize", clampCalculatorToViewport);
  if (calculatorColumns.length < 2) $("#calc-column-field").classList.add("hidden");
  renderCalculator();
}

function setCalculatorOpen(open, anchor = null) {
  const panel = $("#calc-panel");
  const toggle = $("#calc-toggle");
  const widget = $("#calc-widget");
  if (open) {
    widget.classList.add("is-opening");
    panel.classList.remove("hidden", "is-closing");
    widget.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
    if (anchor) positionCalculatorBeside(anchor);
    else clampCalculatorToViewport();
    requestAnimationFrame(() => widget.classList.remove("is-opening"));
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

function calculatorTopBoundary() {
  const header = $(".public-topbar");
  return Math.max(8, (header?.getBoundingClientRect().height || 70) + 12);
}

function setCalculatorPosition(left, top, rect = $("#calc-widget").getBoundingClientRect()) {
  const widget = $("#calc-widget");
  const margin = 8;
  const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
  const maxTop = Math.max(calculatorTopBoundary(), window.innerHeight - rect.height - margin);
  widget.style.left = `${Math.max(margin, Math.min(left, maxLeft))}px`;
  widget.style.top = `${Math.max(calculatorTopBoundary(), Math.min(top, maxTop))}px`;
  widget.style.right = "auto";
  widget.style.bottom = "auto";
}

function positionCalculatorBeside(element) {
  const widget = $("#calc-widget");
  const anchor = element.getBoundingClientRect();
  const rect = widget.getBoundingClientRect();
  const margin = 12;
  const rightSide = anchor.right + margin;
  const leftSide = anchor.left - rect.width - margin;
  const left = rightSide + rect.width <= window.innerWidth - margin
    ? rightSide
    : leftSide >= margin
      ? leftSide
      : anchor.left + anchor.width / 2 - rect.width / 2;
  setCalculatorPosition(left, anchor.top, rect);
}

function clampCalculatorToViewport() {
  const widget = $("#calc-widget");
  if (!widget) return;
  if (!widget.style.left || !widget.style.top) {
    if (widget.classList.contains("is-open")) {
      const rect = widget.getBoundingClientRect();
      const maxTop = Math.max(calculatorTopBoundary(), window.innerHeight - rect.height - 8);
      if (rect.top < calculatorTopBoundary() || rect.bottom > window.innerHeight - 8) {
        setCalculatorPosition(rect.left, Math.max(calculatorTopBoundary(), maxTop), rect);
      }
    }
    return;
  }
  const rect = widget.getBoundingClientRect();
  setCalculatorPosition(rect.left, rect.top, rect);
}

function beginCalculatorDrag(event) {
  const dragHandle = event.target.closest("#calc-toggle, .calc-panel-head");
  if (!dragHandle || (event.target.closest("button") && !event.target.closest("#calc-toggle"))) return;
  const widget = $("#calc-widget");
  const rect = widget.getBoundingClientRect();
  calculatorDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    left: rect.left,
    top: rect.top,
    handle: dragHandle,
    moved: false
  };
  dragHandle.setPointerCapture(event.pointerId);
}

function moveCalculatorDrag(event) {
  if (!calculatorDrag || event.pointerId !== calculatorDrag.pointerId) return;
  const deltaX = event.clientX - calculatorDrag.startX;
  const deltaY = event.clientY - calculatorDrag.startY;
  if (!calculatorDrag.moved && Math.hypot(deltaX, deltaY) < 5) return;
  calculatorDrag.moved = true;
  const widget = $("#calc-widget");
  const rect = widget.getBoundingClientRect();
  setCalculatorPosition(calculatorDrag.left + deltaX, calculatorDrag.top + deltaY, rect);
}

function endCalculatorDrag(event) {
  if (!calculatorDrag || event.pointerId !== calculatorDrag.pointerId) return;
  if (calculatorDrag.moved) {
    suppressCalculatorClick = true;
    setTimeout(() => { suppressCalculatorClick = false; }, 120);
  }
  calculatorDrag = null;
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
    await waitForPaint();
    const headerHeight = $(".public-topbar")?.getBoundingClientRect().height || 70;
    const search = $(".public-search");
    const searchTop = search ? Number.parseFloat(getComputedStyle(search).top) || headerHeight : headerHeight;
    const searchHeight = search?.getBoundingClientRect().height || 0;
    const topOffset = Math.max(headerHeight, searchTop + searchHeight + 16);
    const targetTop = Math.max(0, window.scrollY + section.getBoundingClientRect().top - topOffset);
    window.scrollTo({
      top: targetTop,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });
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
  const totals = Object.fromEntries(PORTFOLIO_SITES.map((site) => {
    const total = lines.reduce((result, [id, quantity]) => {
      const item = calculatorItems.get(id);
      if (item?.site !== site) return result;
      const price = parsePrice(item?.prices?.[column]);
      if (price === null) result.pending += quantity;
      else result.amount += price * quantity;
      return result;
    }, { amount: 0, pending: 0 });
    return [site, total];
  }));
  const displayTotal = (site) => {
    const total = totals[site];
    if (total.pending && !total.amount) return "Tarifa pendiente";
    return `${formatCurrency(total.amount)}${total.pending ? " · tarifa pendiente" : ""}`;
  };
  $("#calc-count").textContent = String(units);
  $("#calc-badge").textContent = String(units);
  $("#calc-mini-total").textContent = `${displayTotal("Cúcuta")} / ${displayTotal("Ocaña")}`;
  $("#calc-total-cucuta").textContent = displayTotal("Cúcuta");
  $("#calc-total-ocana").textContent = displayTotal("Ocaña");
  $("#calc-lines").innerHTML = lines.length
    ? lines.map(([id, quantity]) => {
      const item = calculatorItems.get(id);
      const price = parsePrice(item?.prices?.[column]);
      const subtotal = price === null ? "Pendiente" : formatCurrency(price * quantity);
      const canAdd = price !== null;
      return `<li class="calc-line${item?.isAdditional ? " calc-line-additional" : ""}"><div class="calc-line-copy"><strong>${safe(item?.name || "Servicio")}</strong><small>${item?.isAdditional ? `Adicional de ${safe(item.parentName)} · ` : ""}${safe(item?.site)} · ${quantity} ${quantity === 1 ? "unidad" : "unidades"}</small></div><div class="calc-quantity"><button type="button" data-calc-step="-1" data-calc-id="${safe(id)}" aria-label="Quitar una unidad">−</button><span>${quantity}</span><button type="button" data-calc-step="1" data-calc-id="${safe(id)}" aria-label="Agregar una unidad"${canAdd ? "" : " disabled"}>+</button></div><div class="calc-line-site-totals"><span><small>${safe(item?.site)}</small><strong>${subtotal}</strong></span></div></li>`;
    }).join("")
    : '<li class="calc-empty">Agrega servicios desde el portafolio y aquí verás tu estimado.</li>';
  $$("#public-sections [data-calc-add]").forEach((button) => {
    const id = button.dataset.calcAdd;
    const quantity = calculatorSelection.get(id) || 0;
    const item = calculatorItems.get(id);
    const hasPrice = parsePrice(item?.prices?.[column]) !== null;
    button.disabled = !hasPrice;
    button.classList.toggle("is-selected", quantity > 0);
    button.textContent = hasPrice
      ? (quantity ? `Agregar otra ${item.site} (${quantity})` : `Agregar ${item.site}`)
      : `Tarifa pendiente · ${item?.site || ""}`;
  });
}

function openPublicInfoPopover(trigger, popover) {
  $$("[data-public-info-popover]:popover-open", root).forEach((openPopover) => {
    if (openPopover !== popover) openPopover.hidePopover();
  });
  if (!popover.matches(":popover-open")) popover.showPopover();
  requestAnimationFrame(() => positionPublicInfoPopover(trigger, popover));
}

function closePublicInfoPopover(trigger, popover) {
  if (popover.matches(":popover-open")) popover.hidePopover();
  trigger.setAttribute("aria-expanded", "false");
}

function positionPublicInfoPopover(trigger, popover) {
  const triggerRect = trigger.getBoundingClientRect();
  const margin = 14;
  const width = Math.min(popover.getBoundingClientRect().width, window.innerWidth - margin * 2);
  const height = popover.getBoundingClientRect().height;
  const left = Math.max(margin, Math.min(triggerRect.left, window.innerWidth - width - margin));
  const below = triggerRect.bottom + 9;
  const top = below + height <= window.innerHeight - margin
    ? below
    : Math.max(margin, triggerRect.top - height - 9);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function repositionPublicInfoPopovers() {
  $$("[data-public-info-popover]:popover-open", root).forEach((popover) => {
    const trigger = $$("[data-info-trigger]", root).find((button) => button.dataset.infoTrigger === popover.id);
    if (trigger) positionPublicInfoPopover(trigger, popover);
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
window.addEventListener("resize", repositionPublicInfoPopovers);
window.addEventListener("scroll", repositionPublicInfoPopovers, true);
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
    if (suppressCalculatorClick) return;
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
    const item = calculatorItems.get(id);
    const column = $("#calc-column-select").value;
    const hasPrice = parsePrice(item?.prices?.[column]) !== null;
    if (Number(step.dataset.calcStep) > 0 && !hasPrice) return;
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
    setCalculatorOpen(true, add);
  }
});
loadPublicPortfolio();
