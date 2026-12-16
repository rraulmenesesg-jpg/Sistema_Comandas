import { getSupabaseClient } from "./supabase.js";

/* Cobro mixto bidireccional: dos importes editables, aislados del cobro normal. */
(() => {
  const mount = document.querySelector("[data-cobro]");
  if (!mount) return;

  const roundMoney = value => Math.round((Number(value) || 0) * 100) / 100;
  const randomUuid = () => (typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, ch => {
      const r = (Math.random() * 16) | 0;
      return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
    }));

  const total = Math.max(0, roundMoney(mount.dataset.total));
  const comandaId = mount.dataset.comandaId?.trim() || "";
  const folio = mount.dataset.folio?.trim() || new URLSearchParams(location.search).get("folio") || "";
  const cash = document.querySelector("#efectivo");
  const electronic = document.querySelector("#resto");
  const verify = mount.querySelector("[data-verifica]");
  const register = mount.querySelector("[data-registrar]");
  const resultLabel = mount.querySelector("[data-cambio-et]");
  const resultValue = mount.querySelector("[data-cambio]");
  const resultBox = mount.querySelector("[data-cambio-box]");
  const totalDisplay = mount.querySelector("[data-total-formateado]") || mount.querySelector(".total .cifra");
  const methodLabels = mount.querySelectorAll('input[name="resto-por"]');
  const remainderLabel = mount.querySelector("[data-resto-label]");
  const cobroDer = mount.querySelector(".cobro-der");
  const money = value => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);
  const number = element => Math.max(0, roundMoney(Number.parseFloat(element?.value) || 0));
  if (totalDisplay) totalDisplay.textContent = money(total);

  let cashEdited = false;
  let electronicEdited = false;
  let requestId = randomUuid();
  let submitting = false;

  let errorEl = mount.querySelector("[data-error-cobro]");
  if (!errorEl && cobroDer) {
    errorEl = document.createElement("p");
    errorEl.className = "aviso";
    errorEl.dataset.errorCobro = "";
    errorEl.hidden = true;
    cobroDer.insertBefore(errorEl, register || null);
  }
  const setError = message => {
    if (!errorEl) return;
    errorEl.textContent = message || "";
    errorEl.hidden = !message;
  };

  function update() {
    if (cashEdited && !electronicEdited) electronic.value = Math.max(0, total - number(cash)).toFixed(2);
    if (electronicEdited && !cashEdited) cash.value = Math.max(0, total - number(electronic)).toFixed(2);

    const cashAmount = number(cash);
    const electronicAmount = number(electronic);
    const received = cashAmount + electronicAmount;
    const change = Math.max(0, received - total);
    const pending = Math.max(0, total - received);
    const complete = total > 0 && pending < 0.005;
    const electronicOver = electronicAmount > total + 0.004;

    if (electronicOver) {
      setError("El importe electrónico no puede exceder el saldo pendiente.");
    } else if (!submitting && errorEl?.textContent === "El importe electrónico no puede exceder el saldo pendiente.") {
      setError("");
    }

    resultBox?.classList.toggle("falta", !complete);
    if (resultLabel) resultLabel.textContent = complete ? "Cambio" : "Saldo pendiente";
    if (resultValue) resultValue.textContent = money(complete ? change : pending);

    if (register && !submitting) {
      const base = complete ? (register.dataset.pagada || register.getAttribute("href")) : (register.dataset.parcial || register.getAttribute("href"));
      const url = new URL(base, location.origin);
      if (comandaId) url.searchParams.set("id", comandaId);
      if (folio) url.searchParams.set("folio", folio);
      register.href = url.pathname + url.search;
      register.textContent = complete ? "Registrar pago" : "Registrar pago parcial";
      register.setAttribute(
        "aria-disabled",
        String(!comandaId || total <= 0 || received <= 0 || !verify?.checked || electronicOver),
      );
    }
  }

  cash?.addEventListener("input", () => {
    cashEdited = true;
    requestId = randomUuid();
    setError("");
    update();
  });
  electronic?.addEventListener("input", () => {
    electronicEdited = true;
    requestId = randomUuid();
    setError("");
    update();
  });
  verify?.addEventListener("change", () => {
    requestId = randomUuid();
    setError("");
    update();
  });
  methodLabels.forEach(input => input.addEventListener("change", () => {
    requestId = randomUuid();
    setError("");
    if (remainderLabel) remainderLabel.textContent = input.value === "tarjeta" ? "Por tarjeta" : "Por transferencia";
  }));

  register?.addEventListener("click", async event => {
    event.preventDefault();
    if (submitting || register.getAttribute("aria-disabled") === "true") return;
    if (!comandaId) {
      setError("Selecciona una comanda válida antes de registrar el pago.");
      return;
    }

    const cashAmount = number(cash);
    const electronicAmount = number(electronic);
    const selectedMethod = Array.from(methodLabels).find(input => input.checked)?.value === "tarjeta"
      ? "tarjeta"
      : "transferencia";

    const movimientos = [];
    if (cashAmount > 0) {
      const remainingAfterElectronic = Math.max(0, roundMoney(total - Math.min(electronicAmount, total)));
      const appliedCash = roundMoney(Math.min(cashAmount, remainingAfterElectronic));
      if (appliedCash <= 0 && electronicAmount >= total) {
        setError("El monto electrónico ya cubre el total; deja el efectivo en $0.00.");
        return;
      }
      movimientos.push({
        metodo: "efectivo",
        importe: appliedCash,
        efectivo_recibido: cashAmount,
        verificacion_manual: Boolean(verify?.checked),
      });
    }
    if (electronicAmount > 0) {
      movimientos.push({
        metodo: selectedMethod,
        importe: electronicAmount,
        verificacion_manual: Boolean(verify?.checked),
      });
    }

    if (!movimientos.length) return;

    submitting = true;
    setError("");
    register.setAttribute("aria-disabled", "true");
    register.textContent = "Registrando pago…";

    try {
      const supabase = await getSupabaseClient();
      const { data, error } = await supabase.rpc("registrar_pago_comanda", {
        p_comanda_id: comandaId,
        p_movimientos: movimientos,
        p_request_id: requestId,
      });
      if (error) throw error;

      const rolePrefix = location.pathname.includes("/admin/") ? "/admin/" : "/mesero/";
      const base = data?.estado_pago === "pagada"
        ? (register.dataset.pagada || `${rolePrefix}pagada`)
        : (register.dataset.parcial || `${rolePrefix}parcial`);
      const url = new URL(base, location.origin);
      url.searchParams.set("id", comandaId);
      if (folio) url.searchParams.set("folio", folio);
      if (Number(data?.cambio_entregado) > 0) {
        url.searchParams.set("cambio", String(data.cambio_entregado));
      }
      window.location.assign(url.pathname + url.search);
    } catch (error) {
      console.error("Error al registrar el pago mixto:", error);
      setError(error?.message || "No se pudo registrar el pago. Intenta nuevamente.");
      submitting = false;
      update();
    }
  });

  update();
})();
