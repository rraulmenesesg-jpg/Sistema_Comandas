import { productos } from "./catalogo.js";
import { comandas } from "./comandas.js";
import { supabase } from "../lib/supabase.js";

window.addEventListener("load", async () => {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  console.log("[SUPABASE] Sesión:", sessionData);
  console.log("[SUPABASE] Error:", sessionError);

  const { data: role, error: roleError } =
    await supabase.rpc("get_my_role");

  console.log("[SUPABASE] Rol:", role);
  console.log("[SUPABASE] Error rol:", roleError);
}); 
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

async function renderCatalogo() {
  const mount = $("[data-catalogo-mount]");
  if (!mount) return;

  const filtersMount = $("[data-categorias-mount]");
  const summary = $("[data-resumen-filtro]");

  try {
    const { getSupabaseClient } = await import("../lib/supabase.js");
    const supabase = await getSupabaseClient();

    // Dos consultas acotadas evitan cargar filas innecesarias o ejecutar N+1.
    const [categoriesResult, productsResult] = await Promise.all([
      supabase.from("categorias")
        .select("id,nombre")
        .eq("activa", true)
        .order("nombre"),
      supabase.from("platillos")
        .select("id,categoria_id,nombre,precio")
        .eq("activo", true)
        .order("nombre"),
    ]);

    if (categoriesResult.error) throw categoriesResult.error;
    if (productsResult.error) throw productsResult.error;

    const categories = categoriesResult.data ?? [];
    const categoryById = new Map(categories.map(category => [category.id, category]));
    const catalogProducts = (productsResult.data ?? [])
      .filter(product => categoryById.has(product.categoria_id))
      .map(product => ({
        id: String(product.id),
        nombre: product.nombre,
        categoria: categoryById.get(product.categoria_id).nombre,
        precio: Number(product.precio),
        activo: true,
      }))
      .filter(product => Number.isFinite(product.precio) && product.precio >= 0);

    if (!categories.length || !catalogProducts.length) {
      mount.innerHTML = '<p class="suave" role="status">No hay productos activos disponibles en el catálogo.</p>';
      if (filtersMount) filtersMount.innerHTML = "";
      if (summary) summary.textContent = "Catálogo sin productos activos.";
      return;
    }

    if (filtersMount) {
      filtersMount.innerHTML = [
        '<button class="chip-cat activa" data-filtro-prod="todos" type="button" aria-pressed="true">Todos <span class="cat-num" data-cat-num></span></button>',
        ...categories.map(category => {
          const name = escapeHTML(category.nombre);
          return `<button class="chip-cat" data-filtro-prod="${name}" type="button" aria-pressed="false">${name} <span class="cat-num" data-cat-num></span></button>`;
        }),
      ].join("");
    }

    mount.innerHTML = categories.map(category => {
      const categoryProducts = catalogProducts.filter(product => product.categoria === category.nombre);
      if (!categoryProducts.length) return "";
      const categoryName = escapeHTML(category.nombre);
      const slug = category.nombre.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

      return `
        <section class="familia familia-${slug}" aria-label="${categoryName}">
          <h3>${categoryName}</h3>
          <div class="productos">
            ${categoryProducts.map(product => `
              <article class="prod producto" data-id="${escapeHTML(product.id)}" data-cat="${categoryName}" data-nombre="${escapeHTML(product.nombre)}" data-precio="${product.precio}" data-qty="0">
                <div class="carta-platillo">
                  <h3>${escapeHTML(product.nombre)}</h3>
                  <span class="precio">${money(product.precio)}</span>
                </div>
                <div class="cantidad">
                  <button class="boton menos" type="button" data-menos="${escapeHTML(product.id)}" aria-label="Quitar ${escapeHTML(product.nombre)}" disabled>−</button>
                  <strong class="cant" aria-live="polite">0</strong>
                  <button class="boton mas" type="button" data-mas="${escapeHTML(product.id)}" aria-label="Agregar ${escapeHTML(product.nombre)}">+</button>
                </div>
              </article>`).join("")}
          </div>
        </section>`;
    }).join("");

    $("[data-cat-num]").forEach(badge => {
      const filter = badge.closest("[data-filtro-prod]")?.dataset.filtroProd;
      badge.textContent = filter === "todos"
        ? catalogProducts.length
        : catalogProducts.filter(product => product.categoria === filter).length;
    });

    if (summary) summary.textContent = `Todos los productos · ${catalogProducts.length} opciones`;
  } catch (error) {
    console.error("No fue posible cargar el catálogo de Supabase:", error);
    mount.innerHTML = '<p class="aviso" role="alert">No se pudo cargar el catálogo. Verifica tu conexión y los permisos del usuario.</p>';
    if (filtersMount) filtersMount.innerHTML = "";
    if (summary) summary.textContent = "Error al cargar el catálogo.";
  }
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

await renderCatalogo();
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
