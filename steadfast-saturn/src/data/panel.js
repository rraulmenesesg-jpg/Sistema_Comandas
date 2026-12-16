import { getSupabaseClient } from "../scripts/supabase.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const roundMoney = value => Math.round((Number(value) || 0) * 100) / 100;
const money = value => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(value) || 0);
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const formatFolio = folio => `#${String(folio ?? 0).padStart(3, "0")}`;
const formatTipoOrden = tipo => (tipo === "llevar" ? "Para llevar" : "General");
const formatFechaJornada = value => (value
  ? new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "America/Mexico_City" }).format(new Date(value))
  : "Sin jornada activa");

const params = new URLSearchParams(location.search);
const comandaIdActual = params.get("id")?.trim() || "";
const folioActual = params.get("folio")?.trim() || "";
const rolAdmin = location.pathname.includes("/admin/") || location.pathname.startsWith("/admin-");
const rolePrefix = rolAdmin ? "/admin/" : "/mesero/";
const detailPath = rolAdmin ? "/admin/detalle" : "/mesero/detalle";
const deliveryPath = rolAdmin ? "/admin/entrega" : "/mesero/entrega";

function estadoComandaBadge(comanda) {
  if (comanda.estado_operativo === "cancelada") {
    return { label: "Cancelada", cls: "roja" };
  }
  if (comanda.estado_pago === "pagada") {
    return { label: "Pagada", cls: "verde" };
  }
  if (comanda.estado_pago === "parcial") {
    return { label: "Pago parcial", cls: "amarilla" };
  }
  if (comanda.estado_operativo === "en_preparacion") {
    return { label: "En preparación", cls: "amarilla" };
  }
  if (comanda.estado_operativo === "lista") {
    return { label: "Lista · Por cobrar", cls: "amarilla" };
  }
  if (comanda.estado_operativo === "entregada") {
    return { label: "Pago pendiente", cls: "amarilla" };
  }
  return { label: "En cola", cls: "neutra" };
}

function calcularSaldos(comanda) {
  const total = roundMoney(comanda?.total);
  const pagos = Array.isArray(comanda?.pagos) ? comanda.pagos : [];
  const pagado = roundMoney(pagos.reduce((acc, pago) => acc + (Number(pago.importe) || 0), 0));
  const pendiente = Math.max(0, roundMoney(total - pagado));
  return { total, pagado, pendiente };
}

function comandaQueryParams(comanda) {
  const query = new URLSearchParams();
  if (comanda?.id) query.set("id", comanda.id);
  if (comanda?.folio_diario != null) query.set("folio", String(comanda.folio_diario));
  return query.toString();
}

async function fetchActiveJornada(supabase) {
  const { data, error } = await supabase
    .from("jornadas")
    .select("id, folio_jornada, iniciada_at, estado")
    .eq("estado", "abierta")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function fetchComandaActual(supabase) {
  if (!comandaIdActual && !folioActual) return null;

  const baseSelect = `
    id,
    jornada_id,
    folio_diario,
    tipo_orden,
    estado_operativo,
    estado_pago,
    total,
    received_at,
    items_comanda (
      id,
      nombre_producto_historico,
      cantidad,
      precio_unitario,
      subtotal,
      notas,
      modificadores_item ( nombre )
    ),
    pagos (
      id,
      metodo,
      importe,
      efectivo_recibido,
      cambio_entregado,
      verificacion_manual,
      referencia,
      registrado_at
    )
  `;

  if (comandaIdActual) {
    const { data, error } = await supabase
      .from("comandas")
      .select(baseSelect)
      .eq("id", comandaIdActual)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  const folioNum = Number.parseInt(folioActual, 10);
  if (!Number.isFinite(folioNum) || folioNum <= 0) return null;

  const { data, error } = await supabase
    .from("comandas")
    .select(baseSelect)
    .eq("folio_diario", folioNum)
    .order("received_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function renderJornadaHeader(supabase) {
  const nodes = $$("[data-jornada]");
  if (!nodes.length) return null;
  try {
    const jornada = await fetchActiveJornada(supabase);
    const label = jornada
      ? `Jornada ${String(jornada.folio_jornada).padStart(3, "0")} · ${formatFechaJornada(jornada.iniciada_at)}`
      : "Sin jornada activa (se abre al enviar)";
    nodes.forEach(node => {
      node.textContent = label;
      node.dataset.jornadaSynced = "true";
    });
    return jornada;
  } catch (error) {
    console.error("No fue posible consultar la jornada activa:", error);
    return null;
  }
}

async function renderCatalogo(supabase) {
  const mount = $("[data-catalogo-mount]");
  if (!mount) return;

  const filtersMount = $("[data-categorias-mount]");
  const summary = $("[data-resumen-filtro]");

  try {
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

    $$("[data-cat-num]").forEach(badge => {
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

async function renderComandas(supabase, activeJornada) {
  const mount = $("[data-comandas-mount]");
  const pendientes = $("[data-comandas-por-cobrar]");
  if (!mount && !pendientes) return;

  try {
    let query = supabase
      .from("comandas")
      .select("id, jornada_id, folio_diario, tipo_orden, estado_operativo, estado_pago, total, received_at, pagos(importe)")
      .order("received_at", { ascending: false })
      .limit(50);

    if (mount && activeJornada?.id) {
      query = query.eq("jornada_id", activeJornada.id);
    }

    const { data, error } = await query;
    if (error) throw error;
    const rows = data ?? [];

    if (mount) {
      mount.innerHTML = rows.length ? rows.map(comanda => {
        const badge = estadoComandaBadge(comanda);
        const { pendiente } = calcularSaldos(comanda);
        const qp = comandaQueryParams(comanda);
        const canPay = comanda.estado_operativo !== "cancelada" && comanda.estado_pago !== "pagada" && pendiente > 0;
        return `
          <tr>
            <td><span class="folio-t">${formatFolio(comanda.folio_diario)}</span></td>
            <td>${escapeHTML(formatTipoOrden(comanda.tipo_orden))}</td>
            <td><span class="etiqueta ${badge.cls}">${escapeHTML(badge.label)}</span></td>
            <td>${money(comanda.total)}</td>
            <td class="acciones-tabla">
              <a class="boton secundario" href="${detailPath}?${qp}">Ver detalle</a>
              ${canPay ? `<a class="boton" href="${rolePrefix}cobro?${qp}">Cobrar</a>` : ""}
            </td>
          </tr>`;
      }).join("") : '<tr><td colspan="5" class="suave">No hay comandas registradas en la jornada actual.</td></tr>';
    }

    if (pendientes) {
      const porCobrar = rows.filter(comanda => {
        if (comanda.estado_operativo === "cancelada" || comanda.estado_pago === "pagada") return false;
        return calcularSaldos(comanda).pendiente > 0;
      });
      pendientes.innerHTML = porCobrar.length ? porCobrar.map(comanda => {
        const { pendiente } = calcularSaldos(comanda);
        const qp = comandaQueryParams(comanda);
        return `
          <article class="tarjeta ticket amarillo">
            <span class="folio">${formatFolio(comanda.folio_diario)}</span>
            <p>${escapeHTML(formatTipoOrden(comanda.tipo_orden))} · ${escapeHTML(estadoComandaBadge(comanda).label)}</p>
            <strong class="cifra">${money(pendiente)}</strong>
            <div class="acciones"><a class="boton grande" href="${deliveryPath}?${qp}">Continuar entrega</a></div>
          </article>`;
      }).join("") : '<p class="suave" role="status">No hay comandas por cobrar.</p>';
    }
  } catch (error) {
    console.error("Error al consultar comandas:", error);
    if (mount) mount.innerHTML = '<tr><td colspan="5" class="aviso" role="alert">No se pudieron cargar las comandas.</td></tr>';
    if (pendientes) pendientes.innerHTML = '<p class="aviso" role="alert">No se pudieron cargar las comandas por cobrar.</p>';
  }
}

function renderDetalle(comanda) {
  const mount = $("[data-detalle-comanda]");
  if (!mount) return;

  const heading = $("[data-comanda-encabezado]");
  const state = $("[data-comanda-estado]");
  const items = $("[data-comanda-items]");
  const total = $("[data-comanda-total]");

  mount.dataset.idComanda = comanda?.id ?? "";
  if (!comanda) {
    if (heading) heading.textContent = "Comanda no encontrada";
    if (state) state.textContent = "Sin registro";
    if (items) items.innerHTML = '<li class="suave">No se encontró la comanda solicitada.</li>';
    if (total) total.textContent = money(0);
    return;
  }

  const badge = estadoComandaBadge(comanda);
  const { total: totalNum, pagado, pendiente } = calcularSaldos(comanda);
  if (heading) heading.textContent = `Comanda ${formatFolio(comanda.folio_diario)}`;
  if (state) {
    state.textContent = badge.label;
    state.className = `etiqueta grande-et ${badge.cls}`;
  }

  if (items) {
    const partidas = (comanda.items_comanda ?? []).map(partida => {
      const mods = (partida.modificadores_item ?? []).map(m => m.nombre).filter(Boolean);
      const notaTexto = partida.notas || mods.join(", ");
      return `<li class="fila">
        <span><strong>${partida.cantidad}×</strong> ${escapeHTML(partida.nombre_producto_historico)}
          ${notaTexto ? `<small class="copyright">${escapeHTML(notaTexto)}</small>` : ""}
        </span>
        <strong>${money(partida.subtotal)}</strong>
      </li>`;
    }).join("");
    items.innerHTML = partidas || '<li class="suave">Esta comanda no tiene partidas disponibles.</li>';
  }
  if (total) {
    total.textContent = pagado > 0 && pendiente > 0
      ? `${money(totalNum)} (pendiente ${money(pendiente)})`
      : money(totalNum);
  }

  const qp = comandaQueryParams(comanda);
  $$('a[href$="/cancelar"], a[href$="/editar"]').forEach(link => {
    const url = new URL(link.getAttribute("href"), location.origin);
    link.href = `${url.pathname}?${qp}`;
  });
}

function renderCancelar(comanda) {
  const mount = $("[data-cancelar-comanda]");
  if (!mount) return;
  const title = $("[data-folio-comanda]");
  const aviso = $("[data-aviso-cancelacion]");
  const button = $("[data-requiere]");
  if (title) title.textContent = comanda
    ? `Cancelar comanda ${formatFolio(comanda.folio_diario)}`
    : "Comanda no encontrada";
  if (!comanda && button) button.disabled = true;
  button?.addEventListener("click", () => {
    const motivo = $("#motivo")?.value.trim();
    if (!comanda || !motivo || !$("#confirma")?.checked) return;
    if (aviso) {
      aviso.hidden = false;
      aviso.className = "aviso info";
      aviso.textContent = `Solicitud preparada para cancelar la comanda ${formatFolio(comanda.folio_diario)}. La cancelación en backend se habilitará en el siguiente sprint.`;
    }
  });
}

function renderEntrega(comanda) {
  const mount = $("[data-entrega-mount]");
  if (!mount) return;
  const total = $("[data-total-entrega]");
  const heading = $("h2", mount);
  if (!comanda) {
    if (heading) heading.textContent = "Comanda no encontrada";
    if (total) total.textContent = money(0);
    $$("a", mount).forEach(link => link.setAttribute("aria-disabled", "true"));
    return;
  }

  const { pendiente } = calcularSaldos(comanda);
  if (heading) heading.textContent = `Entrega de comanda ${formatFolio(comanda.folio_diario)}`;
  if (total) total.textContent = money(pendiente);

  const qp = comandaQueryParams(comanda);
  $$("a", mount).forEach(link => {
    const url = new URL(link.getAttribute("href"), location.origin);
    link.href = `${url.pathname}?${qp}`;
    if (link.pathname.endsWith("/cobro") && (pendiente <= 0 || comanda.estado_operativo === "cancelada")) {
      link.setAttribute("aria-disabled", "true");
    }
  });
}

function prepararCobro(comanda) {
  const mount = $("[data-cobro]");
  if (!mount) return;

  const { total, pagado, pendiente } = calcularSaldos(comanda);
  const payable = Boolean(
    comanda &&
    comanda.estado_operativo !== "cancelada" &&
    comanda.estado_pago !== "pagada" &&
    pendiente > 0
  );

  mount.dataset.comandaId = comanda?.id ?? "";
  mount.dataset.folio = comanda?.folio_diario != null ? String(comanda.folio_diario) : "";
  mount.dataset.total = String(payable ? pendiente : 0);
  mount.dataset.totalComanda = String(total);
  mount.dataset.pagado = String(pagado);

  const label = $("[data-folio-cobro]");
  const amount = $("[data-total-formateado]") || $(".total .cifra", mount);
  const register = $("[data-registrar]");

  if (label) {
    if (!comanda) {
      label.textContent = "Selecciona una comanda";
    } else if (comanda.estado_pago === "pagada" || pendiente <= 0) {
      label.textContent = `${formatFolio(comanda.folio_diario)} · Ya liquidada`;
    } else if (pagado > 0) {
      label.textContent = `${formatFolio(comanda.folio_diario)} · Saldo pendiente`;
    } else {
      label.textContent = `${formatFolio(comanda.folio_diario)} · Total a cobrar`;
    }
  }
  if (amount) amount.textContent = money(payable ? pendiente : 0);

  if (register) {
    const url = new URL(register.getAttribute("href") || `${rolePrefix}pagada`, location.origin);
    if (comanda) {
      url.searchParams.set("id", comanda.id);
      url.searchParams.set("folio", String(comanda.folio_diario));
    }
    register.href = url.pathname + url.search;
    if (!payable) register.setAttribute("aria-disabled", "true");
  }
}

function renderResultadoPago(comanda) {
  const pagadaMount = $("[data-resultado-pagada]");
  if (pagadaMount) {
    const montoEl = $("[data-pagada-monto]", pagadaMount);
    const detalleEl = $("[data-pagada-detalle]", pagadaMount);
    if (!comanda) {
      if (montoEl) montoEl.textContent = money(0);
      if (detalleEl) detalleEl.textContent = "Comanda no encontrada";
    } else {
      const { total, pendiente } = calcularSaldos(comanda);
      const cambio = Number(params.get("cambio")) || 0;
      if (montoEl) montoEl.textContent = money(total);
      if (detalleEl) {
        detalleEl.textContent = cambio > 0
          ? `${formatFolio(comanda.folio_diario)} · Saldo pendiente ${money(pendiente)} · Cambio ${money(cambio)}`
          : `${formatFolio(comanda.folio_diario)} · Saldo pendiente ${money(pendiente)}`;
      }
    }
  }

  const parcialMount = $("[data-resultado-parcial]");
  if (parcialMount) {
    const totalEl = $("[data-parcial-total]", parcialMount);
    const pagadoEl = $("[data-parcial-pagado]", parcialMount);
    const pendienteEl = $("[data-parcial-pendiente]", parcialMount);
    const cobrarResto = $("[data-cobrar-resto]", parcialMount);
    if (!comanda) {
      if (totalEl) totalEl.textContent = money(0);
      if (pagadoEl) pagadoEl.textContent = money(0);
      if (pendienteEl) pendienteEl.textContent = money(0);
    } else {
      const { total, pagado, pendiente } = calcularSaldos(comanda);
      const qp = comandaQueryParams(comanda);
      if (totalEl) totalEl.textContent = money(total);
      if (pagadoEl) pagadoEl.textContent = money(pagado);
      if (pendienteEl) pendienteEl.textContent = money(pendiente);
      if (cobrarResto) {
        cobrarResto.href = `${rolePrefix}cobro?${qp}`;
        if (pendiente <= 0) cobrarResto.setAttribute("aria-disabled", "true");
      }
    }
  }
}

function preservarIdentificadorEnNavegacion(comanda) {
  const id = comanda?.id || comandaIdActual;
  const folio = comanda?.folio_diario != null ? String(comanda.folio_diario) : folioActual;
  if (!id && !folio) return;

  $$("a.metodo, .metodos a, a.volver, [data-entrega-mount] a, a[data-registrar], [data-cobrar-resto]").forEach(link => {
    const rawHref = link.getAttribute("href");
    if (!rawHref) return;
    const url = new URL(rawHref, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith(rolePrefix)) return;
    if (url.pathname === `${rolePrefix}comandas` || url.pathname === `${rolePrefix}listas` || url.pathname === "/mesero") return;
    if (id) url.searchParams.set("id", id);
    if (folio) url.searchParams.set("folio", folio);
    link.href = url.pathname + url.search + url.hash;
  });
}

async function renderPlancha(supabase) {
  const mount = $("[data-plancha-mount]");
  if (!mount) return;

  const MAX_VISIBLES = 3;

  const pintarCola = (rows) => {
    if (!rows.length) {
      mount.innerHTML = '<div class="vacia">Sin comandas por preparar</div>';
      return;
    }

    mount.innerHTML = rows.map((comanda, index) => {
      const itemsHtml = (comanda.items_comanda ?? []).map(partida => {
        const mods = (partida.modificadores_item ?? []).map(m => m.nombre).filter(Boolean);
        const nota = partida.notas || mods.join(", ");
        return `
          <li>
            <b>${partida.cantidad}×</b>
            <span>
              ${escapeHTML(partida.nombre_producto_historico)}
              ${nota ? `<small>${escapeHTML(nota)}</small>` : ""}
            </span>
          </li>`;
      }).join("");

      return `
        <article
          class="post${index === 0 ? " prioridad" : ""}"
          data-comanda-id="${escapeHTML(comanda.id)}"
          data-created-at="${escapeHTML(comanda.received_at || "")}"
          ${index >= MAX_VISIBLES ? "hidden" : ""}
        >
          <span class="folio">${formatFolio(comanda.folio_diario)}</span>
          <ul>${itemsHtml}</ul>
          <button class="boton" data-lista type="button">Marcar lista</button>
        </article>`;
    }).join("") + '<div class="vacia" hidden>Sin comandas por preparar</div>';

    // Actualiza colores de semáforo al instante
    $$("[data-created-at]", mount).forEach(ticket => {
      const createdAt = Date.parse(ticket.dataset.createdAt || "");
      if (!Number.isFinite(createdAt)) return;
      const minutos = Math.max(0, (Date.now() - createdAt) / 60_000);
      ticket.classList.toggle("verde", minutos <= 5);
      ticket.classList.toggle("amarillo", minutos > 5 && minutos <= 10);
      ticket.classList.toggle("rojo", minutos > 10);
    });
  };

  const cargarPlancha = async () => {
    try {
      const { data, error } = await supabase
        .from("comandas")
        .select(`
          id,
          folio_diario,
          tipo_orden,
          estado_operativo,
          received_at,
          items_comanda (
            id,
            nombre_producto_historico,
            cantidad,
            notas,
            modificadores_item ( nombre )
          )
        `)
        .in("estado_operativo", ["en_cola", "en_preparacion"])
        .order("received_at", { ascending: true });

      if (error) throw error;
      pintarCola(data ?? []);
    } catch (error) {
      console.error("Error al cargar comandas en plancha:", error);
      mount.innerHTML = '<div class="vacia">No se pudieron cargar las comandas en plancha.</div>';
    }
  };

  // Al presionar "Marcar lista", actualiza estado_operativo en Supabase y avanza la cola FIFO
  mount.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-lista]");
    if (!btn || btn.disabled) return;

    const post = btn.closest(".post");
    const comandaId = post?.dataset.comandaId;
    if (!comandaId) return;

    btn.disabled = true;
    const textoOriginal = btn.textContent;
    btn.textContent = "Marcando…";

    try {
      const { error } = await supabase
        .from("comandas")
        .update({ estado_operativo: "lista" })
        .eq("id", comandaId);

      if (error) throw error;

      post.remove();
      const sig = $(".post[hidden]", mount);
      if (sig) sig.hidden = false;

      const visibles = $$(".post", mount).filter(p => !p.hidden);
      visibles.forEach((p, i) => p.classList.toggle("prioridad", i === 0));
      const vacia = $(".vacia", mount);
      if (vacia) vacia.hidden = visibles.length > 0;
    } catch (error) {
      console.error("No se pudo marcar la comanda como lista:", error);
      btn.disabled = false;
      btn.textContent = textoOriginal;
    }
  });

  await cargarPlancha();

  // Realtime: escucha nuevas comandas o cambios de estado en tiempo real
  supabase
    .channel("plancha-comandas-realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "comandas" },
      () => {
        cargarPlancha();
      }
    )
    .subscribe();
}

const supabase = await getSupabaseClient();
const activeJornada = await renderJornadaHeader(supabase);
await renderCatalogo(supabase);
await renderComandas(supabase, activeJornada);
await renderPlancha(supabase);

let comandoActual = null;
try {
  comandoActual = await fetchComandaActual(supabase);
} catch (error) {
  console.error("No fue posible consultar la comanda solicitada:", error);
}

renderDetalle(comandoActual);
renderCancelar(comandoActual);
renderEntrega(comandoActual);
prepararCobro(comandoActual);
renderResultadoPago(comandoActual);
preservarIdentificadorEnNavegacion(comandoActual);

// Se ejecuta después de inyectar los productos porque panel.js agrega los controles de cantidad.
await import("../scripts/panel.js");
