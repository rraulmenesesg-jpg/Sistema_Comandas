import { productos } from "./catalogo.js";
import { comandas } from "./comandas.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = value => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(value) || 0);
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const params = new URLSearchParams(location.search);
const folioActual = params.get("folio");
const comandoActual = comandas.find(item => String(item.folio) === String(folioActual));
const productosPorId = new Map(productos.map(producto => [producto.id, producto]));
const rolAdmin = location.pathname.includes("/admin/") || location.pathname.startsWith("/admin-");
const detailPath = rolAdmin ? "/admin/detalle" : "/mesero/detalle";
const deliveryPath = rolAdmin ? "/admin/entrega" : "/mesero/entrega";

function renderCatalogo() {
  const mount = $("[data-catalogo-mount]");
  if (!mount) return;

  const categorias = [...new Set(productos.filter(p => p.activo).map(p => p.categoria))];
  mount.innerHTML = categorias.map(categoria => `
    <section class="familia familia-${categoria.toLowerCase()}" aria-label="${escapeHTML(categoria)}">
      <h3>${escapeHTML(categoria)}</h3>
      <div class="productos">
        ${productos.filter(p => p.activo && p.categoria === categoria).map(producto => `
          <article class="prod producto" data-id="${escapeHTML(producto.id)}" data-cat="${escapeHTML(producto.categoria)}" data-nombre="${escapeHTML(producto.nombre)}" data-precio="${producto.precio}" data-qty="0">
            <div class="carta-platillo">
              <h3>${escapeHTML(producto.nombre)}</h3>
              <span class="precio">${money(producto.precio)}</span>
            </div>
            <div class="cantidad">
              <button class="boton menos" type="button" data-menos="${escapeHTML(producto.id)}" aria-label="Quitar ${escapeHTML(producto.nombre)}" disabled>−</button>
              <strong class="cant" aria-live="polite">0</strong>
              <button class="boton mas" type="button" data-mas="${escapeHTML(producto.id)}" aria-label="Agregar ${escapeHTML(producto.nombre)}">+</button>
            </div>
          </article>`).join("")}
      </div>
    </section>`).join("");

  $$("[data-cat-num]").forEach((badge, index) => {
    const filter = badge.closest("[data-filtro-prod]")?.dataset.filtroProd;
    badge.textContent = filter === "todos"
      ? productos.filter(p => p.activo).length
      : productos.filter(p => p.activo && p.categoria === filter).length;
  });
}

function renderComandas() {
  const mount = $("[data-comandas-mount]");
  if (mount) {
    mount.innerHTML = comandas.length ? comandas.map(comanda => `
      <tr>
        <td><span class="folio-t">#${String(comanda.folio).padStart(3, "0")}</span></td>
        <td>${escapeHTML(comanda.tipo)}</td>
        <td><span class="etiqueta ${comanda.estado === "En preparación" ? "amarilla" : "neutra"}">${escapeHTML(comanda.estado)}</span></td>
        <td>${money(comanda.total)}</td>
        <td class="acciones-tabla"><a class="boton secundario" href="${detailPath}?folio=${encodeURIComponent(comanda.folio)}">Ver detalle</a>${comanda.estado === "Pago pendiente" ? `<a class="boton" href="${rolAdmin ? "/admin" : "/mesero"}/mixto?folio=${encodeURIComponent(comanda.folio)}">Cobro mixto</a>` : ""}</td>
      </tr>`).join("") : '<tr><td colspan="5" class="suave">No hay comandas registradas.</td></tr>';
  }

  const pendientes = $("[data-comandas-por-cobrar]");
  if (pendientes) {
    const items = comandas.filter(c => c.estado === "Pago pendiente");
    pendientes.innerHTML = items.length ? items.map(c => `
      <article class="tarjeta ticket amarillo">
        <span class="folio">#${String(c.folio).padStart(3, "0")}</span>
        <p>${escapeHTML(c.tipo)}</p>
        <strong class="cifra">${money(c.total)}</strong>
        <div class="acciones"><a class="boton grande" href="${deliveryPath}?folio=${encodeURIComponent(c.folio)}">Continuar entrega</a></div>
      </article>`).join("") : '<p class="suave" role="status">No hay comandas por cobrar.</p>';
  }
}

function renderDetalle() {
  const mount = $("[data-detalle-comanda]");
  if (!mount) return;
  const heading = $("[data-comanda-encabezado]");
  const state = $("[data-comanda-estado]");
  const items = $("[data-comanda-items]");
  const total = $("[data-comanda-total]");
  mount.dataset.idComanda = comandoActual?.folio ?? "";
  if (!comandoActual) {
    if (heading) heading.textContent = "Comanda no encontrada";
    if (state) state.textContent = "Sin registro";
    if (items) items.innerHTML = '<li class="suave">No se encontró la comanda solicitada.</li>';
    if (total) total.textContent = money(0);
    return;
  }

  if (heading) heading.textContent = `Comanda #${String(comandoActual.folio).padStart(3, "0")}`;
  if (state) state.textContent = comandoActual.estado;
  if (items) {
    const partidas = (comandoActual.items ?? []).map(partida => {
      const producto = productosPorId.get(partida.productoId);
      if (!producto) return "";
      const subtotal = producto.precio * partida.cantidad;
      return `<li class="fila">
        <span><strong>${partida.cantidad}×</strong> ${escapeHTML(producto.nombre)}
          ${partida.nota ? `<small class="copyright">${escapeHTML(partida.nota)}</small>` : ""}
        </span>
        <strong>${money(subtotal)}</strong>
      </li>`;
    }).join("");
    items.innerHTML = partidas || '<li class="suave">Esta comanda no tiene partidas disponibles.</li>';
  }
  if (total) total.textContent = money(comandoActual.total);

  $$('a[href$="-cancelar"], a[href="/cancelar"], a[href="/admin-cancelar"], a[href="/admin/cancelar"]').forEach(link => {
    const url = new URL(link.href, location.origin);
    url.searchParams.set("folio", comandoActual.folio);
    link.href = url.pathname + url.search;
  });
}

function renderCancelar() {
  const mount = $("[data-cancelar-comanda]");
  if (!mount) return;
  const title = $("[data-folio-comanda]");
  const aviso = $("[data-aviso-cancelacion]");
  const button = $("[data-requiere]");
  if (title) title.textContent = comandoActual
    ? `Cancelar comanda #${String(comandoActual.folio).padStart(3, "0")}`
    : "Comanda no encontrada";
  if (!comandoActual && button) button.disabled = true;
  button?.addEventListener("click", () => {
    const motivo = $("#motivo")?.value.trim();
    if (!comandoActual || !motivo || !$("#confirma")?.checked) return;
    if (aviso) {
      aviso.hidden = false;
      aviso.className = "aviso info";
      aviso.textContent = `Solicitud preparada para cancelar la comanda #${comandoActual.folio}. La persistencia se conectará al backend.`;
    }
  });
}

function renderEntrega() {
  const mount = $("[data-entrega-mount]");
  if (!mount) return;
  const total = $("[data-total-entrega]");
  const heading = $("h2", mount);
  if (!comandoActual) {
    if (heading) heading.textContent = "Comanda no encontrada";
    if (total) total.textContent = money(0);
    return;
  }
  if (heading) heading.textContent = `Entrega de comanda #${String(comandoActual.folio).padStart(3, "0")}`;
  if (total) total.textContent = money(comandoActual.total);
  $$("a", mount).forEach(link => {
    const url = new URL(link.href, location.origin);
    url.searchParams.set("folio", comandoActual.folio);
    link.href = url.pathname + url.search;
  });
}

function prepararCobro() {
  const mount = $("[data-cobro]");
  if (!mount) return;
  const total = comandoActual?.total ?? 0;
  mount.dataset.total = String(total);
  const label = $("[data-folio-cobro]");
  const amount = $("[data-total-formateado]");
  const register = $("[data-registrar]");
  if (label) label.textContent = comandoActual ? `Comanda #${comandoActual.folio}` : "Selecciona una comanda";
  if (amount) amount.textContent = money(total);
  if (register) {
    const url = new URL(register.href, location.origin);
    if (comandoActual) url.searchParams.set("folio", comandoActual.folio);
    register.href = url.pathname + url.search;
    register.setAttribute("aria-disabled", String(!comandoActual));
  }
}

renderCatalogo();
renderComandas();
renderDetalle();
renderCancelar();
renderEntrega();
prepararCobro();

// Conserva el folio al cambiar de método de pago o regresar a la comanda.
function preservarFolioEnNavegacion() {
  if (!folioActual) return;
  const rolePrefix = rolAdmin ? "/admin/" : "/mesero/";
  $("a.metodo, .metodos a, a.volver, [data-entrega-mount] a, a[data-registrar]").forEach(link => {
    const url = new URL(link.getAttribute("href") || "", location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith(rolePrefix)) return;
    url.searchParams.set("folio", folioActual);
    link.href = url.pathname + url.search + url.hash;
  });
}
preservarFolioEnNavegacion();

// Se ejecuta después de inyectar los productos porque panel.js agrega los controles de cantidad.
await import("../scripts/panel.js");
