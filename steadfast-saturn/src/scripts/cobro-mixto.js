/* Cobro mixto bidireccional: dos importes editables, aislados del cobro normal. */
(() => {
  const mount = document.querySelector("[data-cobro]");
  if (!mount) return;

  const total = Math.max(0, Number(mount.dataset.total) || 0);
  const cash = document.querySelector("#efectivo");
  const electronic = document.querySelector("#resto");
  const verify = mount.querySelector("[data-verifica]");
  const register = mount.querySelector("[data-registrar]");
  const resultLabel = mount.querySelector("[data-cambio-et]");
  const resultValue = mount.querySelector("[data-cambio]");
  const resultBox = mount.querySelector("[data-cambio-box]");
  const totalDisplay = mount.querySelector("[data-total-formateado]") || mount.querySelector(".total .cifra");
  const methodLabels = mount.querySelectorAll('input[name="resto-por"]');
  const remainderLabel = mount.querySelector('[data-resto-label]');
  const money = value => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);
  const number = element => Math.max(0, Number.parseFloat(element?.value) || 0);
  if (totalDisplay) totalDisplay.textContent = money(total);

  let cashEdited = false;
  let electronicEdited = false;

  function update() {
    if (cashEdited && !electronicEdited) electronic.value = Math.max(0, total - number(cash)).toFixed(2);
    if (electronicEdited && !cashEdited) cash.value = Math.max(0, total - number(electronic)).toFixed(2);

    const received = number(cash) + number(electronic);
    const change = Math.max(0, received - total);
    const pending = Math.max(0, total - received);
    const complete = total > 0 && pending < 0.005;

    resultBox?.classList.toggle("falta", !complete);
    if (resultLabel) resultLabel.textContent = complete ? "Cambio" : "Saldo pendiente";
    if (resultValue) resultValue.textContent = money(complete ? change : pending);

    if (register) {
      const base = complete ? (register.dataset.pagada || register.getAttribute("href")) : (register.dataset.parcial || register.getAttribute("href"));
      const url = new URL(base, location.origin);
      const folio = new URLSearchParams(location.search).get("folio");
      if (folio) url.searchParams.set("folio", folio);
      register.href = url.pathname + url.search;
      register.textContent = complete ? "Registrar pago" : "Registrar pago parcial";
      register.setAttribute("aria-disabled", String(total <= 0 || received <= 0 || !verify?.checked));
    }
  }

  cash?.addEventListener("input", () => { cashEdited = true; update(); });
  electronic?.addEventListener("input", () => { electronicEdited = true; update(); });
  verify?.addEventListener("change", update);
  methodLabels.forEach(input => input.addEventListener("change", () => {
    if (remainderLabel) remainderLabel.textContent = input.value === "tarjeta" ? "Por tarjeta" : "Por transferencia";
  }));
  register?.addEventListener("click", event => {
    if (register.getAttribute("aria-disabled") === "true") event.preventDefault();
  });
  update();
})();
