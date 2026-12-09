/* Comportamiento básico del panel. Las vistas funcionan sin este archivo;
   aquí solo se simula lo mínimo para probar el flujo. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const money = n => '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bloquear = (el, si) => el.setAttribute('aria-disabled', si ? 'true' : 'false');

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

  /* Nueva comanda: contador por producto */
  const carta = $('.carta');
  if (carta) {
    const prods = $$('.prod', carta).map(el => ({
      el, id: el.dataset.id, nombre: el.dataset.nombre, precio: +el.dataset.precio,
      qty: +el.dataset.qty || 0, nota: el.dataset.nota || '', abierta: false
    }));
    const lineas = $('.lineas'), total = $('[data-total]'), enviar = $('.enviar');
    const por = id => prods.find(p => p.id === id);

    function pintar() {
      let suma = 0, n = 0;
      prods.forEach(p => {
        p.el.classList.toggle('activo', p.qty > 0);
        $('.cant', p.el).textContent = p.qty;
        suma += p.qty * p.precio; n += p.qty;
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
          ${p.abierta ? `<input class="nota-in" data-nota-in="${p.id}" value="${esc(p.nota)}" placeholder="Ej. sin cebolla">` : (p.nota ? `<span class="nota-ver">${esc(p.nota)}</span>` : '')}
        </li>`).join('') : '<li class="vacio">Toca + para agregar productos</li>';
      total.textContent = money(suma);
      bloquear(enviar, n === 0);
    }

    document.addEventListener('click', e => {
      const mas = e.target.closest('[data-mas]'), menos = e.target.closest('[data-menos]'), nota = e.target.closest('[data-nota]');
      if (mas) { por(mas.dataset.mas).qty++; pintar(); }
      else if (menos) { const p = por(menos.dataset.menos); p.qty = Math.max(0, p.qty - 1); if (!p.qty) { p.nota = ''; p.abierta = false; } pintar(); }
      else if (nota) { const p = por(nota.dataset.nota); p.abierta = true; pintar(); const i = $(`[data-nota-in="${p.id}"]`); if (i) i.focus(); }
    });
    document.addEventListener('input', e => {
      const i = e.target.closest('[data-nota-in]');
      if (i) por(i.dataset.notaIn).nota = i.value;
    });
    pintar();
  }

  /* Cobro: efectivo, transferencia, tarjeta y mixto */
  const cobro = $('[data-cobro]');
  if (cobro) {
    const totalC = +cobro.dataset.total;
    const registrar = $('[data-registrar]');
    const cambioBox = $('[data-cambio-box]'), cambioEt = $('[data-cambio-et]'), cambioVal = $('[data-cambio]');
    const verif = $('[data-verifica]');
    const num = el => (el ? parseFloat(el.value) || 0 : 0);
    const efectivo = $('#recibido'), ef = $('#efectivo'), resto = $('#resto');
    let manual = false;

    function actualizar() {
      let bloqueado = false;
      if (efectivo) {
        const dif = num(efectivo) - totalC;
        cambioBox.classList.toggle('falta', dif < 0);
        cambioEt.textContent = dif < 0 ? 'Faltan' : 'Cambio';
        cambioVal.textContent = money(Math.abs(dif));
        bloqueado = dif < 0;
      }
      if (ef && resto) {
        if (!manual) resto.value = Math.max(totalC - num(ef), 0);
        const pagado = num(ef) + num(resto), dif = pagado - totalC;
        cambioBox.classList.toggle('falta', dif < 0);
        cambioEt.textContent = dif < 0 ? 'Saldo restante' : 'Cambio';
        cambioVal.textContent = money(dif < 0 ? -dif : Math.min(dif, num(ef)));
        registrar.firstChild.nodeValue = dif < 0 ? 'Registrar pago parcial' : 'Registrar pago';
        registrar.setAttribute('href', dif < 0 ? registrar.dataset.parcial : registrar.dataset.pagada);
        bloqueado = pagado <= 0;
      }
      if (verif && !verif.checked) bloqueado = true;
      bloquear(registrar, bloqueado);
    }

    if (ef) ef.addEventListener('input', () => { manual = false; actualizar(); });
    if (resto) resto.addEventListener('input', () => { manual = true; actualizar(); });
    [efectivo, verif].forEach(el => el && el.addEventListener(el === verif ? 'change' : 'input', actualizar));
    actualizar();
  }

  /* Plancha: al marcar lista se quita la comanda y entra la siguiente */
  $$('[data-lista]').forEach(btn => btn.addEventListener('click', () => {
    const post = btn.closest('.post');
    if (!post) return;
    post.remove();
    const sig = $('.post[hidden]');
    if (sig) sig.hidden = false;
    const vacia = $('.vacia');
    if (vacia && !$('.post')) vacia.hidden = false;
  }));

  /* Resumen: filtro de productos más vendidos */
  $$('.chip[data-filtro]').forEach(chip => chip.addEventListener('click', () => {
    $$('.chip[data-filtro]').forEach(c => c.classList.toggle('activa', c === chip));
    const f = chip.dataset.filtro;
    $$('[data-cat]').forEach(tr => { tr.hidden = f !== 'todos' && tr.dataset.cat !== f; });
  }));
})();
