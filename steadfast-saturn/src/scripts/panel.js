import { getSupabaseClient } from "./supabase.js";

/* Comportamiento básico del panel y envío de comandas a Supabase. */
(async function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const money = n => '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bloquear = (el, si) => el && el.setAttribute('aria-disabled', si ? 'true' : 'false');
  const randomUuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
      const r = (Math.random() * 16) | 0;
      return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    }));

  /* Botones que esperan una confirmación (checkbox) */
  $$('[data-requiere]').forEach(btn => {
    const chk = $(btn.dataset.requiere);
    if (!chk) return;
    const act = () => bloquear(btn, !chk.checked);
    chk.addEventListener('change', act);
    act();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[aria-disabled=true]');
    if (b) e.preventDefault();
  });

  /* Nueva comanda: contador por producto, filtros y notas rápidas */
  const carta = $('.carta');
  if (carta) {
    const prods = $$('.prod', carta).map(el => ({
      el,
      id: el.dataset.id,
      cat: el.dataset.cat || 'Todos',
      nombre: el.dataset.nombre,
      precio: +el.dataset.precio,
      qty: +el.dataset.qty || 0,
      nota: el.dataset.nota || '',
      abierta: false
    }));
    const lineas = $('.lineas');
    const total = $('[data-total]');
    const enviar = $('.enviar');
    const resumenFiltro = $('[data-resumen-filtro]');
    const notasRapidas = ['Sin cebolla', 'Sin cilantro', 'Con todo', 'Con queso'];
    let filtroActual = 'todos';
    let draftIdempotencyKey = randomUuid();
    let enviando = false;

    const pieBorrador = $('.pie-borrador');
    let errorEl = $('[data-error-comanda]', pieBorrador || document);
    if (!errorEl && pieBorrador) {
      errorEl = document.createElement('p');
      errorEl.className = 'aviso';
      errorEl.dataset.errorComanda = '';
      errorEl.hidden = true;
      pieBorrador.prepend(errorEl);
    }
    const setDraftError = msg => {
      if (!errorEl) return;
      errorEl.textContent = msg || '';
      errorEl.hidden = !msg;
    };

    const por = id => prods.find(p => p.id === id);

    const conteoCats = { todos: prods.length };
    prods.forEach(p => { conteoCats[p.cat] = (conteoCats[p.cat] || 0) + 1; });
    const filtros = $$('[data-filtro-prod]');

    function filtrar() {
      prods.forEach(p => { p.el.hidden = filtroActual !== 'todos' && p.cat !== filtroActual; });
      filtros.forEach(btn => {
        const key = btn.dataset.filtroProd;
        const activo = key === filtroActual;
        btn.classList.toggle('activa', activo);
        btn.setAttribute('aria-pressed', String(activo));
        const badge = btn.querySelector('[data-cat-num]');
        if (badge) badge.textContent = conteoCats[key] || 0;
      });
      if (resumenFiltro) {
        const nombre = filtroActual === 'todos' ? 'Todos los productos' : filtroActual;
        resumenFiltro.textContent = nombre + ' · ' + (conteoCats[filtroActual] || 0) + ' opciones';
      }
    }

    function pintar() {
      let suma = 0, n = 0;
      prods.forEach(p => {
        p.el.classList.toggle('activo', p.qty > 0);
        $('.cant', p.el).textContent = p.qty;
        $('.menos', p.el).disabled = p.qty === 0;
        suma += p.qty * p.precio;
        n += p.qty;
      });
      const act = prods.filter(p => p.qty > 0);
      lineas.innerHTML = act.length ? act.map(p => `
        <li class="linea" data-id="${p.id}">
          <span class="nom">${esc(p.nombre)}</span><span class="sub">${money(p.qty * p.precio)}</span>
          <div class="ctl">
            <button type="button" class="mini" data-menos="${p.id}" aria-label="Quitar uno">−</button>
            <span class="cq">${p.qty}</span>
            <button type="button" class="mini mas-m" data-mas="${p.id}" aria-label="Agregar uno">+</button>
            <button type="button" class="nota-btn" data-nota="${p.id}">${p.nota || p.abierta ? 'Editar nota' : '+ Nota'}</button>
          </div>
          ${p.nota ? `<span class="nota-ver">${esc(p.nota)}</span>` : ''}
          ${p.abierta ? `<div class="nota-opciones">${notasRapidas.map(nota => `<button type="button" class="nota-chip${p.nota === nota ? ' activa' : ''}" data-setnota="${p.id}" data-valor="${nota}">${nota}</button>`).join('')}<button type="button" class="nota-chip clara" data-clearnota="${p.id}">Quitar nota</button></div>` : ''}
        </li>`).join('') : '<li class="vacio">Toca + para agregar productos</li>';
      total.textContent = money(suma);
      if (n === 0) draftIdempotencyKey = randomUuid();
      if (!enviando) bloquear(enviar, n === 0);
    }

    enviar?.addEventListener('click', async event => {
      event.preventDefault();
      if (enviando || enviar.getAttribute('aria-disabled') === 'true') return;

      const act = prods.filter(p => p.qty > 0);
      if (!act.length) return;

      enviando = true;
      setDraftError('');
      bloquear(enviar, true);
      const originalHtml = enviar.innerHTML;
      enviar.textContent = 'Enviando a plancha…';

      try {
        const supabase = await getSupabaseClient();
        const tipoOrden = $('input[name="tipo"]:checked')?.value === 'llevar' ? 'llevar' : 'general';
        const items = act.map(p => ({
          platillo_id: Number(p.id),
          cantidad: p.qty,
          nota: p.nota || null,
          modificadores: p.nota ? [p.nota] : [],
        }));

        const { error } = await supabase.rpc('crear_comanda', {
          p_idempotency_key: draftIdempotencyKey,
          p_tipo_orden: tipoOrden,
          p_items: items,
          p_nombre_cliente: null,
        });
        if (error) throw error;

        draftIdempotencyKey = randomUuid();
        const destino = enviar.getAttribute('href') || (location.pathname.includes('/admin/') ? '/admin/comandas' : '/mesero');
        window.location.assign(destino);
      } catch (error) {
        console.error('No se pudo registrar la comanda:', error);
        setDraftError(error?.message || 'No se pudo enviar la comanda. Intenta nuevamente.');
        enviando = false;
        enviar.innerHTML = originalHtml;
        bloquear(enviar, prods.every(p => p.qty === 0));
      }
    });

    document.addEventListener('click', e => {
      const filtro = e.target.closest('[data-filtro-prod]');
      const mas = e.target.closest('[data-mas]');
      const menos = e.target.closest('[data-menos]');
      const nota = e.target.closest('[data-nota]');
      const setNota = e.target.closest('[data-setnota]');
      const clearNota = e.target.closest('[data-clearnota]');
      if (filtro) {
        filtroActual = filtro.dataset.filtroProd;
        filtrar();
        carta.scrollTop = 0;
      } else if (mas) {
        por(mas.dataset.mas).qty++;
        setDraftError('');
        pintar();
      } else if (menos) {
        const p = por(menos.dataset.menos);
        p.qty = Math.max(0, p.qty - 1);
        if (!p.qty) { p.nota = ''; p.abierta = false; }
        setDraftError('');
        pintar();
      } else if (nota) {
        const p = por(nota.dataset.nota);
        prods.forEach(x => { if (x !== p) x.abierta = false; });
        p.abierta = !p.abierta;
        pintar();
      } else if (setNota) {
        const p = por(setNota.dataset.setnota);
        p.nota = setNota.dataset.valor;
        p.abierta = false;
        pintar();
      } else if (clearNota) {
        const p = por(clearNota.dataset.clearnota);
        p.nota = '';
        p.abierta = false;
        pintar();
      }
    });
    filtrar();
    pintar();
  }

  // Los pagos se aíslan por flujo para evitar que el mixto altere los métodos normales.
  if (location.pathname.split("/").filter(Boolean).pop() === "mixto") {
    import("./cobro-mixto.js");
  } else if (["cobro", "transferencia", "tarjeta"].includes(location.pathname.split("/").filter(Boolean).pop())) {
    import("./cobro.js");
  }

  /* Semáforo visual: verde 0–5 min, amarillo >5–10 min, rojo >10 min. */
  const actualizarSemaforo = () => {
    $$('[data-created-at]').forEach(ticket => {
      let createdAt = Date.parse(ticket.dataset.createdAt || '');
      if (!Number.isFinite(createdAt)) {
        const minutosDemo = Number(ticket.dataset.minutosDemo);
        if (!Number.isFinite(minutosDemo)) return;
        createdAt = Date.now() - minutosDemo * 60_000;
        ticket.dataset.createdAt = new Date(createdAt).toISOString();
      }
      const minutos = Math.max(0, (Date.now() - createdAt) / 60_000);
      ticket.classList.toggle('verde', minutos <= 5);
      ticket.classList.toggle('amarillo', minutos > 5 && minutos <= 10);
      ticket.classList.toggle('rojo', minutos > 10);
    });
  };
  if ($('[data-created-at]')) { actualizarSemaforo(); window.setInterval(actualizarSemaforo, 30_000); }

  /* Plancha estática de demostración (solo cuando no está conectada a Supabase) */
  if (!$('[data-plancha-mount]')) {
    const refrescarPlancha = () => {
      const visibles = $$('.post').filter(p => !p.hidden);
      visibles.forEach((p, i) => p.classList.toggle('prioridad', i === 0));
      const vacia = $('.vacia');
      if (vacia) vacia.hidden = visibles.length > 0;
    };
    $$('[data-lista]').forEach(btn => btn.addEventListener('click', () => {
      const post = btn.closest('.post');
      if (!post) return;
      post.remove();
      const sig = $('.post[hidden]');
      if (sig) sig.hidden = false;
      refrescarPlancha();
    }));
    if ($('.plancha')) refrescarPlancha();
  }

  /* Jornada local de prototipo; al integrar Supabase, openedAt/closedAt serán timestamps del servidor. */
  const JORNADA_KEY = 'los-pepes:jornada-activa:v1';
  const HISTORIAL_KEY = 'los-pepes:jornadas:v1';
  const leerJSON = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
  const guardarJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const fechaJornada = value => value ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'America/Mexico_City' }).format(new Date(value)) : 'Sin jornada abierta';
  const leerJornada = () => leerJSON(JORNADA_KEY, null);
  function cerrarJornada() {
    const activa = leerJornada();
    if (!activa || activa.closedAt) return false;
    activa.closedAt = new Date().toISOString();
    const historial = leerJSON(HISTORIAL_KEY, []);
    guardarJSON(HISTORIAL_KEY, [activa, ...historial]);
    guardarJSON(JORNADA_KEY, activa);
    return true;
  }
  const jornada = leerJornada();
  $$('[data-jornada]').forEach(el => {
    if (el.dataset.jornadaSynced === 'true') return;
    el.textContent = jornada && !jornada.closedAt ? 'Jornada ' + String(jornada.numero).padStart(3, '0') + ' · ' + fechaJornada(jornada.openedAt) : 'Sin jornada activa';
  });
  $$('[data-jornada-fecha]').forEach(el => { el.textContent = jornada && !jornada.closedAt ? 'Fecha de apertura: ' + fechaJornada(jornada.openedAt) : 'No hay una jornada abierta.'; });
  $$('[data-cerrar-jornada]').forEach(link => link.addEventListener('click', event => { if (!$('#reviso')?.checked) { event.preventDefault(); return; } cerrarJornada(); }));
  /* Resumen: filtro de productos más vendidos */
  $$('.chip[data-filtro]').forEach(chip => chip.addEventListener('click', () => {
    $$('.chip[data-filtro]').forEach(c => c.classList.toggle('activa', c === chip));
    const f = chip.dataset.filtro;
    $$('[data-cat]').forEach(tr => { tr.hidden = f !== 'todos' && tr.dataset.cat !== f; });
  }));
})();
