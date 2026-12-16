import { getSupabaseClient } from "./supabase.js";

/* Cobro normal: efectivo, transferencia y tarjeta comparten el flujo, no el cálculo mixto. */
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
  const method = location.pathname.split("/").filter(Boolean).pop();
  const input = document.querySelector(method === "cobro" ? "#recibido" : "#importe");
  const refInput = document.querySelector("#ref");
  const verify = mount.querySelector("[data-verifica]");
  const register = mount.querySelector("[data-registrar]");
  const resultLabel = mount.querySelector("[data-cambio-et]");
  const resultValue = mount.querySelector("[data-cambio]");
  const resultBox = mount.querySelector("[data-cambio-box]");
  const amountDisplay = mount.querySelector("[data-total-formateado]") || mount.querySelector(".total .cifra");
  const cobroDer = mount.querySelector(".cobro-der");
  const money = value => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);
  const value = () => Math.max(0, roundMoney(Number.parseFloat(input?.value) || 0));
  const folio = mount.dataset.folio?.trim() || new URLSearchParams(location.search).get("folio") || "";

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

  if (amountDisplay) amountDisplay.textContent = money(total);
  if (input && method !== "cobro") input.value = total > 0 ? total.toFixed(2) : "";

  function update() {
    const received = value();
    const cash = method === "cobro";
    const difference = cash ? received - total : total - received;
    const validAmount = total > 0 && (cash ? received >= total : Math.abs(difference) < 0.005);
    const verified = cash || Boolean(verify?.checked);
    const canSubmit = Boolean(comandaId) && validAmount && verified;

    if (resultLabel) resultLabel.textContent = cash ? (difference >= 0 ? "Cambio" : "Saldo pendiente") : "Saldo pendiente";
    if (resultValue) resultValue.textContent = money(Math.max(0, difference));
    resultBox?.classList.toggle("falta", !validAmount);

    if (register && !submitting) {
      const base = register.dataset.pagada || register.getAttribute("href") || location.pathname.replace(/\/$/, "");
      const url = new URL(base, location.origin);
      if (comandaId) url.searchParams.set("id", comandaId);
      if (folio) url.searchParams.set("folio", folio);
      register.href = url.pathname + url.search;
      register.setAttribute("aria-disabled", String(!canSubmit));
      register.textContent = "Registrar pago";
    }
  }

  const resetAttempt = () => {
    requestId = randomUuid();
    setError("");
    update();
  };

  input?.addEventListener("input", resetAttempt);
  refInput?.addEventListener("input", resetAttempt);
  verify?.addEventListener("change", resetAttempt);

  register?.addEventListener("click", async event => {
    event.preventDefault();
    if (submitting || register.getAttribute("aria-disabled") === "true") return;
    if (!comandaId) {
      setError("Selecciona una comanda válida antes de registrar el pago.");
      return;
    }

    const received = value();
    const cash = method === "cobro";
    const movimientos = cash
      ? [{
        metodo: "efectivo",
        importe: roundMoney(total),
        efectivo_recibido: roundMoney(received),
        verificacion_manual: true,
      }]
      : [{
        metodo: method === "tarjeta" ? "tarjeta" : "transferencia",
        importe: roundMoney(received),
        verificacion_manual: Boolean(verify?.checked),
        referencia: refInput?.value.trim() || null,
      }];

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
      const base = data?.estado_pago === "parcial"
        ? (register.dataset.parcial || `${rolePrefix}parcial`)
        : (register.dataset.pagada || register.getAttribute("href") || `${rolePrefix}pagada`);
      const url = new URL(base, location.origin);
      url.searchParams.set("id", comandaId);
      if (folio) url.searchParams.set("folio", folio);
      if (Number(data?.cambio_entregado) > 0) {
        url.searchParams.set("cambio", String(data.cambio_entregado));
      }
      window.location.assign(url.pathname + url.search);
    } catch (error) {
      console.error("Error al registrar el pago:", error);
      setError(error?.message || "No se pudo registrar el pago. Intenta nuevamente.");
      submitting = false;
      update();
    }
  });

  update();
})();
