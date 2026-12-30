import { db } from "./firebase.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { iconSvg } from "./icons.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const formatContactMessage = (value) => safe(value).replace(
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
  (email) => `<a class="public-contact-email" href="mailto:${email}">${email}</a>`
);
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
  const matches = currencyless.match(/\d(?:[\d.,]*\d)?/g) || [];
  if (matches.length !== 1) return null;
  let numeric = matches[0];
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
  const hasDescription = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(String(value ?? "").replace(/\bCOP\b/gi, ""));
  return numeric === null || hasDescription ? formatPrice(value) : formatCurrency(numeric);
}

function isTextTariff(value) {
  const raw = String(value ?? "").trim();
  return Boolean(raw && !/^N\/?A$/i.test(raw) && !/\d/.test(raw));
}

function renderSitePriceCell(site, sitePrices, itemId, itemName, parentName = "", contactMessage = "", portfolioName = "", year = "") {
  const siteItemId = `${itemId}::${site}`;
  const prices = sitePrices[site] || {};
  const whatsappDigits = "";
  const hasContactMessage = Boolean(String(contactMessage).trim());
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
      const needsInquiry = false;
      const message = `Hola, quisiera consultar la tarifa del servicio o examen "${itemName}"${parentName ? `, relacionado con ${parentName}` : ""}, sede ${site}, del portafolio "${portfolioName}"${year ? ` con vigencia ${year}` : ""}. La tarifa aparece como "${String(value).trim()}".`;
      const inquiryLink = needsInquiry
        ? `<a class="public-whatsapp-link" href="https://wa.me/${whatsappDigits}?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer" aria-label="Consultar por WhatsApp la tarifa de ${safe(itemName)} para ${safe(site)}" title="Consultar esta tarifa por WhatsApp"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884"/></svg></a>`
        : "";
      const inquiryButton = hasContactMessage && isTextTariff(value)
        ? `<button class="public-contact-trigger" type="button" data-contact-message-trigger aria-label="Ver mensaje para consultar la tarifa de ${safe(itemName)}${parentName ? `, relacionado con ${safe(parentName)}` : ""} en ${safe(site)}" title="Ver mensaje de consulta"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></button>`
        : "";
      return `<div class="public-price"><span>${safe(column)}</span><div class="public-price-value"><strong>${safe(displayPrice(value))}</strong>${inquiryButton}</div></div>`;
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
  const siteDetails = data.siteDetails || {};
  const normalizeSiteKey = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const normalizedSiteDetails = new Map(
    Object.entries(siteDetails).map(([site, details]) => [normalizeSiteKey(site), details])
  );
  const siteDetailsMarkup = PORTFOLIO_SITES.map((site) => {
    const siteKey = normalizeSiteKey(site);
    const details = siteDetails[site] || normalizedSiteDetails.get(siteKey) || {};
    const address = details.address || details.direccion || data[`${siteKey}Address`] || data[`${siteKey}Direccion`] || "";
    const hours = details.hours || details.horario || data[`${siteKey}Hours`] || data[`${siteKey}Horario`] || "";
    if (!address && !hours) return "";
    return `<article class="public-location-card"><h3>${safe(site)}</h3>${address ? `<p><strong>Dirección</strong><span>${safe(address)}</span></p>` : ""}${hours ? `<p><strong>Horario</strong><span>${safe(hours)}</span></p>` : ""}</article>`;
  }).join("");
  const siteDetailsSection = siteDetailsMarkup
    ? `<section class="public-locations" aria-label="Direcciones y horarios">${siteDetailsMarkup}</section>`
    : "";
  const sections = (data.sections || []).map((section, index) => {
    const items = (section.items || []).map((item, itemIndex) => {
      const calcId = `service-${section.id || index}-${item.id || itemIndex}`;
      const itemSitePrices = resolveSitePrices(item.sitePrices, item.prices, data.site);
      const hasSubServices = Boolean(item.subServices?.length);
      const hasOwnPrices = PORTFOLIO_SITES.some((site) =>
        Object.values(itemSitePrices[site] || {}).some((value) => String(value ?? "").trim() !== "")
      );
      const isSubServiceGroup = hasSubServices && !hasOwnPrices;
      const prices = isSubServiceGroup ? "" : PORTFOLIO_SITES.map((site) => renderSitePriceCell(
        site, itemSitePrices, calcId, item.name || "Servicio", "", data.contactMessage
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
          subService.name || "Servicio o examen",
          item.name || "Servicio",
          data.contactMessage
        )).join("");
        return `<article class="public-related-service" role="row"><div class="public-related-service-name" role="cell"><span class="public-additional-label">Servicio / examen</span><strong>${safe(subService.name || "Servicio o examen")}</strong>${subService.description ? `<p>${safe(subService.description)}</p>` : ""}</div>${subServicePrices}</article>`;
      }).join("");
      const detailContent = `${item.description ? `<p>${safe(item.description)}</p>` : ""}${item.schedule ? `<p><strong>Horario:</strong> ${safe(item.schedule)}</p>` : ""}`;
      const infoId = `public-info-${section.id || index}-${item.id || itemIndex}`;
      const infoButton = `<button class="public-info-button" type="button" data-info-trigger="${safe(infoId)}" aria-controls="${safe(infoId)}" aria-expanded="false" aria-label="Ver indicaciones de ${safe(item.name)}" title="Ver indicaciones">i</button>`;
      const details = `<div id="${safe(infoId)}" class="public-info-popover" popover="auto" data-public-info-popover><header><strong>Indicaciones</strong><button type="button" class="public-info-close" data-info-close="${safe(infoId)}" aria-label="Cerrar indicaciones">×</button></header><div>${detailContent || "<p>No hay indicaciones registradas.</p>"}</div></div>`;
      const serviceName = `${safe(item.name)}${components.length || subServices ? ":" : ""}`;
      const relatedContent = subServices
        ? `<section class="public-related-services" role="cell" aria-label="Servicios y exámenes relacionados con ${safe(item.name)}"><header><strong>Servicios y exámenes de ${safe(item.name)}</strong><small>Tarifas independientes; agrega cada sede por separado.</small></header><div class="public-related-table" role="table"><div class="public-related-table-header" role="row"><span role="columnheader">Servicio / examen</span><span role="columnheader">Cúcuta</span><span role="columnheader">Ocaña</span></div><div role="rowgroup">${subServices}</div></div></section>`
        : "";
      const serviceRow = `<article class="public-item${isSubServiceGroup ? " public-item-group" : ""}" role="row"><div class="public-item-main" role="cell"><div class="public-item-title"><h3>${serviceName}</h3>${infoButton}</div>${list}${details}</div>${prices}${relatedContent}</article>`;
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
        <div class="public-section-columns" role="group" aria-label="Tarifas por sede">
          <span>Servicio o examen</span><span>Cúcuta</span><span>Ocaña</span>
        </div>
        <span class="public-section-chevron" aria-hidden="true"></span>
      </summary>
      <div class="public-section-items">
        <div class="public-price-table" role="table" aria-label="Servicios y tarifas por sede">
          <div class="public-price-table-body" role="rowgroup">${items || '<p class="public-section-empty">Aún no hay servicios en esta sección.</p>'}</div>
        </div>
      </div>
    </details>`;
  }).join("");
  const calculator = `<aside id="calc-widget" class="calc-widget" aria-label="Calculadora de tarifas"><button id="calc-toggle" class="calc-launch" type="button" aria-expanded="false" aria-controls="calc-panel" aria-label="Abrir calculadora de tarifas"><span class="calc-launch-icon">${iconSvg("calculator")}</span><span class="calc-launch-copy"><strong>Arma tu estimado</strong><small><span id="calc-count">0</span> servicios seleccionados</small></span><strong id="calc-mini-total" class="calc-mini-total">Dos sedes</strong><span id="calc-badge" class="calc-launch-badge">0</span></button><section id="calc-panel" class="calc-panel hidden" aria-label="Resumen de tu estimado"><header class="calc-panel-head"><div><span class="eyebrow">TU SELECCIÓN</span><h2>Estimado de servicios por trabajador</h2></div><button id="calc-close" class="calc-close" type="button" aria-label="Minimizar calculadora">×</button></header><label id="calc-column-field" class="calc-column-field">Modalidad de tarifa<select id="calc-column-select">${calculatorColumns.map((column) => `<option value="${safe(column)}">${safe(calculatorColumnLabels.get(column))}</option>`).join("")}</select></label><ul id="calc-lines" class="calc-lines"></ul><div class="calc-totals"><div><span>Cúcuta</span><strong id="calc-total-cucuta">${formatCurrency(0)}</strong></div><div><span>Ocaña</span><strong id="calc-total-ocana">${formatCurrency(0)}</strong></div></div><p class="calc-disclaimer">Estimado independiente para cada sede. Confirma tarifas y disponibilidad con nuestro equipo.</p><button id="calc-clear" class="calc-clear" type="button">Vaciar selección</button></section></aside>`;
  const contactDialog = `<dialog id="public-contact-dialog" class="public-contact-dialog" aria-labelledby="public-contact-title"><div class="public-contact-dialog-content"><header><span class="public-contact-dialog-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></span><button class="public-contact-dialog-close" type="button" data-contact-dialog-close aria-label="Cerrar mensaje">×</button></header><h2 id="public-contact-title">Mensaje para consultas de tarifas</h2><p id="public-contact-message">${formatContactMessage(data.contactMessage || "")}</p><button class="button button-primary" type="button" data-contact-dialog-close>Entendido</button></div></dialog>`;
  const portfolioLink = `public.html?slug=${encodeURIComponent(data.slug || slug)}&view=portfolio`;
  const guideLink = data.includeGuide !== false
    ? `<nav class="public-view-switcher" aria-label="Acceso a la guía comercial"><a class="public-guide-link" href="opcion.html?slug=${encodeURIComponent(data.slug || slug)}"><span class="public-guide-icon">${iconSvg("document")}</span><span><strong>Consultar guía comercial</strong><small>Elige la sede: Cúcuta u Ocaña</small></span><span aria-hidden="true">→</span></a></nav>`
    : "";
  root.innerHTML = `${guideLink}<header class="public-cover"><div class="public-cover-copy"><span class="public-kicker">PORTAFOLIO DE SERVICIOS</span><h1>${safe(data.name)}</h1>${data.description ? `<p>${safe(data.description)}</p>` : ""}<div class="public-meta"><span>Cúcuta</span><span>Ocaña</span><span>${safe(data.category)}</span><span>Vigencia ${safe(data.year)}</span></div></div><div class="public-logo-wrap">${logo}</div><button class="public-cover-scroll" type="button" aria-label="Bajar a las tarifas"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v15M6 13l6 6 6-6"/></svg></button></header>${siteDetailsSection}${ipcNote}<section class="public-catalog"><div id="public-catalog-heading" class="public-catalog-heading"><div><span class="eyebrow">EXPLORA EL PORTAFOLIO</span><h2>Servicios y tarifas</h2><p class="muted">Las tarifas se muestran por separado para Cúcuta y Ocaña.</p></div></div><label class="public-search"><span class="sr-only">Buscar servicio</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="public-search" type="search" placeholder="Buscar servicio o examen"><small id="public-result-count"></small></label><div id="public-sections">${sections || '<section class="error-card"><p>Este portafolio no tiene secciones publicadas.</p></section>'}</div><p id="public-no-results" class="public-no-results hidden">No encontramos servicios con esa búsqueda.</p></section>${calculator}`;
  root.querySelector(".public-cover-scroll")?.addEventListener("click", () => {
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    $("#public-catalog-heading")?.scrollIntoView({ behavior, block: "start" });
  });
  root.querySelector(".public-kicker")?.remove();
  root.querySelector(".public-meta")?.remove();
  root.insertAdjacentHTML("beforeend", contactDialog);
  const searchLabel = $("#public-search").closest(".public-search");
  const searchBox = document.createElement("div");
  searchBox.className = "public-search";
  const searchIcon = searchLabel.querySelector("svg");
  const searchIconButton = document.createElement("button");
  searchIconButton.className = "public-search-icon-button";
  searchIconButton.type = "button";
  searchIconButton.setAttribute("aria-label", "Enfocar búsqueda");
  searchIconButton.append(searchIcon);
  searchIconButton.addEventListener("click", () => $("#public-search").focus());
  const searchInputLabel = document.createElement("label");
  searchInputLabel.className = "sr-only";
  searchInputLabel.htmlFor = "public-search";
  searchInputLabel.textContent = "Buscar servicio";
  const searchNavigation = document.createElement("div");
  searchNavigation.className = "public-search-navigation";
  searchNavigation.setAttribute("role", "group");
  searchNavigation.setAttribute("aria-label", "Navegar por los resultados");
  searchNavigation.innerHTML = '<button id="public-search-prev" class="public-search-arrow" type="button" data-search-step="-1" aria-label="Resultado anterior" title="Resultado anterior" disabled>↑</button><span id="public-search-position" class="public-search-position" aria-live="polite">0 / 0</span><button id="public-search-next" class="public-search-arrow" type="button" data-search-step="1" aria-label="Resultado siguiente" title="Resultado siguiente" disabled>↓</button>';
  searchBox.append(searchIconButton, searchInputLabel, $("#public-search"), $("#public-result-count"), searchNavigation);
  searchLabel.replaceWith(searchBox);
  $(".public-topbar").insertBefore(searchBox, $(".public-topbar").querySelector(".brand"));
  searchIconButton.setAttribute("aria-label", "Buscar servicios y exámenes");
  searchIconButton.setAttribute("title", "Buscar servicios y exámenes");
  searchIconButton.setAttribute("aria-expanded", "false");
  searchIconButton.addEventListener("click", () => {
    if (window.matchMedia("(max-width: 620px)").matches) {
      const expanded = searchBox.classList.toggle("is-expanded");
      searchIconButton.setAttribute("aria-expanded", String(expanded));
      if (expanded) $("#public-search").focus();
      else {
        $("#public-search").value = "";
        $("#public-search").dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    $("#public-search").focus();
  });
  searchBox.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !searchBox.classList.contains("is-expanded")) return;
    event.preventDefault();
    searchBox.classList.remove("is-expanded");
    searchIconButton.setAttribute("aria-expanded", "false");
    $("#public-search").value = "";
    $("#public-search").dispatchEvent(new Event("input", { bubbles: true }));
    searchIconButton.focus();
  });
  searchNavigation.addEventListener("click", (event) => {
    const step = event.target.closest("[data-search-step]");
    if (step) void navigateSearchResult(Number(step.dataset.searchStep));
  });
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

function togglePublicSection(section) {
  if (sectionTransitioning) return;
  sectionTransitioning = true;
  updateSearchNavigationControls();
  try {
    if (!section.open) {
      $$("#public-sections > [data-public-section]").forEach((other) => {
        if (other !== section && other.open) other.open = false;
      });
    }
    section.open = !section.open;
  } finally {
    sectionTransitioning = false;
    updateSearchNavigationControls();
  }
}

function renderCalculator() {
  const column = $("#calc-column-select")?.value || calculatorColumns[0];
  const lines = [...calculatorSelection.entries()].reverse();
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
      return `<li class="calc-line${item?.isAdditional ? " calc-line-additional" : ""}" data-calc-line><div class="calc-line-copy"><strong>${safe(item?.name || "Servicio")}</strong><small>${item?.isAdditional ? `Servicio o examen de ${safe(item.parentName)} · ` : ""}${safe(item?.site)} · ${quantity} ${quantity === 1 ? "unidad" : "unidades"}</small></div><div class="calc-line-actions"><div class="calc-quantity"><button type="button" data-calc-step="-1" data-calc-id="${safe(id)}" aria-label="Quitar una unidad">−</button><span>${quantity}</span><button type="button" data-calc-step="1" data-calc-id="${safe(id)}" aria-label="Agregar una unidad"${canAdd ? "" : " disabled"}>+</button></div><button class="calc-remove" type="button" data-calc-remove="${safe(id)}" aria-label="Quitar ${safe(item?.name || "servicio")} completo" title="Quitar elemento">×</button></div><div class="calc-line-site-totals"><span><small>${safe(item?.site)}</small><strong>${subtotal}</strong></span></div></li>`;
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

function animateCalculatorAdd(source) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof Element.prototype.animate !== "function") return;
  const target = $("#calc-lines .calc-line");
  if (!target) return;
  const originRect = source.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const startX = originRect.left + originRect.width / 2;
  const startY = originRect.top + originRect.height / 2;
  const endX = targetRect.left + Math.min(targetRect.width / 2, 110);
  const endY = targetRect.top + targetRect.height / 2;
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const arc = Math.max(110, Math.min(190, Math.hypot(deltaX, deltaY) * .24));
  const point = (progress, rise, scale, rotation) => ({
    transform: `translate(calc(-50% + ${deltaX * progress}px), calc(-50% + ${deltaY * progress - arc * rise}px)) scale(${scale}) rotate(${rotation}deg)`,
    opacity: 1 - progress * .72,
    offset: progress
  });
  const token = document.createElement("span");
  token.className = "calc-flight-token";
  token.setAttribute("aria-hidden", "true");
  token.innerHTML = iconSvg("package");
  token.style.left = `${startX}px`;
  token.style.top = `${startY}px`;
  document.body.append(token);
  const animation = token.animate([
    { transform: "translate(-50%, -50%) scale(1) rotate(0deg)", opacity: 1, offset: 0 },
    point(.25, .75, .96, 5),
    point(.5, 1, .86, 11),
    point(.75, .75, .66, 18),
    { transform: `translate(calc(-50% + ${deltaX}px), calc(-50% + ${deltaY}px)) scale(.25) rotate(24deg)`, opacity: 0, offset: 1 }
  ], { duration: 1180, easing: "cubic-bezier(.42,0,.24,1)" });
  animation.onfinish = () => token.remove();
  animation.oncancel = () => token.remove();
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

document.addEventListener("input", (event) => {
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
  const contactTrigger = event.target.closest("[data-contact-message-trigger]");
  if (contactTrigger) {
    const dialog = $("#public-contact-dialog");
    if (!dialog.open) dialog.showModal();
    return;
  }
  const contactDialog = $("#public-contact-dialog");
  if (event.target.closest("[data-contact-dialog-close]") || event.target === contactDialog) {
    contactDialog.close();
    return;
  }
  const searchStep = event.target.closest("[data-search-step]");
  if (searchStep) {
    void navigateSearchResult(Number(searchStep.dataset.searchStep));
    return;
  }
  const sectionSummary = event.target.closest(".public-section-title");
  if (sectionSummary) {
    if (event.target.closest(".public-search")) return;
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
    const item = calculatorItems.get(id);
    const column = $("#calc-column-select").value;
    const hasPrice = parsePrice(item?.prices?.[column]) !== null;
    if (Number(step.dataset.calcStep) > 0 && !hasPrice) return;
    const current = calculatorSelection.get(id) || 0;
    const next = current + Number(step.dataset.calcStep);
    if (next <= 0) calculatorSelection.delete(id);
    else {
      if (Number(step.dataset.calcStep) > 0) calculatorSelection.delete(id);
      calculatorSelection.set(id, next);
    }
    renderCalculator();
    return;
  }
  const add = event.target.closest("[data-calc-add]");
  if (add && !add.disabled) {
    const id = add.dataset.calcAdd;
    const quantity = (calculatorSelection.get(id) || 0) + 1;
    calculatorSelection.delete(id);
    calculatorSelection.set(id, quantity);
    renderCalculator();
    setCalculatorOpen(true);
    requestAnimationFrame(() => animateCalculatorAdd(add));
    return;
  }
  const remove = event.target.closest("[data-calc-remove]");
  if (remove) {
    calculatorSelection.delete(remove.dataset.calcRemove);
    renderCalculator();
    return;
  }
});
loadPublicPortfolio();
