/* Comportamiento básico del panel. Las vistas funcionan sin este archivo;
   aquí solo se simula lo mínimo para probar el flujo. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const money = n => '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bloquear = (el, si) => el && el.setAttribute('aria-disabled', si ? 'true' : 'false');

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
      bloquear(enviar, n === 0);
    }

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
        pintar();
      } else if (menos) {
        const p = por(menos.dataset.menos);
        p.qty = Math.max(0, p.qty - 1);
        if (!p.qty) { p.nota = ''; p.abierta = false; }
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

  /* Cobro mixto: el cambio solo puede salir del efectivo recibido. */
  const cobro = $('[data-cobro]');
  if (cobro) {
    const totalC = Math.max(0, Number(cobro.dataset.total) || 0);
    const registrar = $('[data-registrar]');
    const cambioBox = $('[data-cambio-box]');
    const cambioEt = $('[data-cambio-et]');
    const cambioVal = $('[data-cambio]');
    const verif = $('[data-verifica]');
    const num = el => Math.max(0, Number.parseFloat(el?.value) || 0);
    const efectivo = $('#recibido');
    const ef = $('#efectivo');
    const resto = $('#resto');
    const metodoResto = $$('input[name="resto-por"]');
    const etiquetaResto = $('label[for="resto"]');
    let restoManual = false;

    function actualizar() {
      let bloqueado = false;

      if (ef && resto) {
        const efectivoRecibido = num(ef);
        if (!restoManual) {
          resto.value = Math.max(totalC - efectivoRecibido, 0).toFixed(2);
        }

        const electronico = num(resto);
        const saldoPorCubrir = Math.max(totalC - electronico, 0);
        const excedenteElectronico = Math.max(electronico - Math.max(totalC - efectivoRecibido, 0), 0);
        const cambio = Math.max(efectivoRecibido - saldoPorCubrir, 0);
        const pendiente = Math.max(totalC - electronico - efectivoRecibido, 0);

        cambioBox.classList.toggle('falta', pendiente > 0 || excedenteElectronico > 0);
        if (excedenteElectronico > 0) {
          cambioEt.textContent = 'Excede el saldo';
          cambioVal.textContent = money(excedenteElectronico);
          bloqueado = true;
        } else if (pendiente > 0) {
          cambioEt.textContent = 'Saldo restante';
          cambioVal.textContent = money(pendiente);
        } else {
          cambioEt.textContent = 'Cambio';
          cambioVal.textContent = money(cambio);
        }

        if (registrar) {
          registrar.textContent = pendiente > 0 ? 'Registrar pago parcial' : 'Registrar pago';
          const destino = pendiente > 0 ? registrar.dataset.parcial : registrar.dataset.pagada;
          const url = new URL(destino || registrar.getAttribute('href'), location.origin);
          const folio = new URLSearchParams(location.search).get('folio');
          if (folio) url.searchParams.set('folio', folio);
          registrar.setAttribute('href', url.pathname + url.search);
        }

        bloqueado ||= electronico + efectivoRecibido <= 0;
      } else if (efectivo) {
        const recibido = num(efectivo);
        const pendiente = Math.max(totalC - recibido, 0);
        const cambio = Math.max(recibido - totalC, 0);
        cambioBox.classList.toggle('falta', pendiente > 0);
        cambioEt.textContent = pendiente > 0 ? 'Saldo restante' : 'Cambio';
        cambioVal.textContent = money(pendiente || cambio);
        bloqueado = pendiente > 0;
      }

      if (verif && !verif.checked) bloqueado = true;
      bloquear(registrar, bloqueado);
    }

    ef?.addEventListener('input', () => { restoManual = false; actualizar(); });
    resto?.addEventListener('input', () => { restoManual = true; actualizar(); });
    efectivo?.addEventListener('input', actualizar);
    verif?.addEventListener('change', actualizar);

    metodoResto.forEach(input => input.addEventListener('change', () => {
      if (etiquetaResto) etiquetaResto.textContent = input.value === 'tarjeta'
        ? 'Por tarjeta'
        : 'Por transferencia';
    }));

    actualizar();
  }

  /* Semáforo visual: verde 0–5 min, amarillo >5–10 min, rojo >10 min. */
  const actualizarSemaforo = () => {
    $$('[data-created-at]').forEach(ticket => {
      const createdAt = Date.parse(ticket.dataset.createdAt || '');
      if (!Number.isFinite(createdAt)) return;
      const minutos = Math.max(0, (Date.now() - createdAt) / 60_000);
      ticket.classList.toggle('verde', minutos <= 5);
      ticket.classList.toggle('amarillo', minutos > 5 && minutos <= 10);
      ticket.classList.toggle('rojo', minutos > 10);
    });
  };
  if ($('[data-created-at]')) { actualizarSemaforo(); window.setInterval(actualizarSemaforo, 30_000); }

  /* Plancha: al marcar lista se quita la comanda y entra la siguiente. */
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
  /* Jornada local de prototipo; al integrar Supabase, openedAt/closedAt serán timestamps del servidor. */
  const JORNADA_KEY = 'los-pepes:jornada-activa:v1';
  const HISTORIAL_KEY = 'los-pepes:jornadas:v1';
  const leerJSON = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
  const guardarJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const fechaJornada = value => value ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'America/Mexico_City' }).format(new Date(value)) : 'Sin jornada abierta';
  const leerJornada = () => leerJSON(JORNADA_KEY, null);
  function abrirJornada() {
    const activa = leerJornada();
    if (activa && !activa.closedAt) return activa;
    const historial = leerJSON(HISTORIAL_KEY, []);
    const numero = (historial[0]?.numero || activa?.numero || 0) + 1;
    const nueva = { numero, openedAt: new Date().toISOString(), closedAt: null };
    guardarJSON(JORNADA_KEY, nueva);
    return nueva;
  }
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
  $('[data-jornada]').forEach(el => { el.textContent = jornada && !jornada.closedAt ? 'Jornada ' + String(jornada.numero).padStart(3, '0') + ' · ' + fechaJornada(jornada.openedAt) : 'Sin jornada activa'; });
  $('[data-jornada-fecha]').forEach(el => { el.textContent = jornada && !jornada.closedAt ? 'Fecha de apertura: ' + fechaJornada(jornada.openedAt) : 'No hay una jornada abierta.'; });
  $('.enviar').forEach(link => link.addEventListener('click', () => { if (link.getAttribute('aria-disabled') !== 'true') abrirJornada(); }));
  $('[data-cerrar-jornada]').forEach(link => link.addEventListener('click', event => { if (!$('#reviso')?.checked) { event.preventDefault(); return; } cerrarJornada(); }));
  /* Resumen: filtro de productos más vendidos */
  $$('.chip[data-filtro]').forEach(chip => chip.addEventListener('click', () => {
    $$('.chip[data-filtro]').forEach(c => c.classList.toggle('activa', c === chip));
    const f = chip.dataset.filtro;
    $$('[data-cat]').forEach(tr => { tr.hidden = f !== 'todos' && tr.dataset.cat !== f; });
  }));
})();
