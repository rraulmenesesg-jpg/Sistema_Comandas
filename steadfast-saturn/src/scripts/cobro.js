/* Cobro normal: efectivo, transferencia y tarjeta comparten el flujo, no el cálculo mixto. */
(() => {
  const mount = document.querySelector("[data-cobro]");
  if (!mount) return;

  const total = Math.max(0, Number(mount.dataset.total) || 0);
  const method = location.pathname.split("/").filter(Boolean).pop();
  const input = document.querySelector(method === "cobro" ? "#recibido" : "#importe");
  const verify = mount.querySelector("[data-verifica]");
  const register = mount.querySelector("[data-registrar]");
  const resultLabel = mount.querySelector("[data-cambio-et]");
  const resultValue = mount.querySelector("[data-cambio]");
  const resultBox = mount.querySelector("[data-cambio-box]");
  const amountDisplay = mount.querySelector("[data-total-formateado]") || mount.querySelector(".total .cifra");
  const money = value => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);
  const value = () => Math.max(0, Number.parseFloat(input?.value) || 0);
  const folio = new URLSearchParams(location.search).get("folio");

  if (amountDisplay) amountDisplay.textContent = money(total);
  if (input && method !== "cobro") input.value = total.toFixed(2);

  function update() {
    const received = value();
    const cash = method === "cobro";
    const difference = cash ? received - total : total - received;
    const validAmount = total > 0 && (cash ? received >= total : Math.abs(difference) < 0.005);
    const verified = cash || Boolean(verify?.checked);

    if (resultLabel) resultLabel.textContent = cash ? (difference >= 0 ? "Cambio" : "Saldo pendiente") : "Saldo pendiente";
    if (resultValue) resultValue.textContent = money(cash ? Math.max(0, difference) : Math.max(0, difference));
    resultBox?.classList.toggle("falta", !validAmount);

    if (register) {
      const base = register.dataset.pagada || register.getAttribute("href") || location.pathname.replace(/\\/$/, "");
      const url = new URL(base, location.origin);
      if (folio) url.searchParams.set("folio", folio);
      register.href = url.pathname + url.search;
      register.setAttribute("aria-disabled", String(!validAmount || !verified));
      register.textContent = "Registrar pago";
    }
  }

  input?.addEventListener("input", update);
  verify?.addEventListener("change", update);
  register?.addEventListener("click", event => {
    if (register.getAttribute("aria-disabled") === "true") event.preventDefault();
  });
  update();
})();
