// src/scripts/login.js
import { getSupabaseClient } from "./supabase.js";

const ROLE_ROUTES = Object.freeze({
    administrador: "/admin/",
    mesero: "/mesero/",
    taquero: "/taquero/",
});

function setFeedback(element, message) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-visible", Boolean(message));
}

function setSubmittingState(button, isSubmitting) {
    if (!button) return;
    button.disabled = isSubmitting;
    const label = button.querySelector("span");
    if (label) {
        label.textContent = isSubmitting ? "Validando..." : "Iniciar sesión";
    }
}

/**
 * Enlaza la lógica de autenticación solo cuando existe DOM y formulario objetivo.
 */
export function initLogin() {
    if (typeof document === "undefined") return;

    const form = document.querySelector("#login-form");
    if (!form) return;

    const emailInput = document.querySelector("#email");
    const passwordInput = document.querySelector("#password");
    const toggleButton = document.querySelector("#toggle-password");
    const submitButton = document.querySelector("#submit-button");
    const feedback = document.querySelector("#form-feedback");

    if (toggleButton && passwordInput) {
        toggleButton.addEventListener("click", () => {
            const showPassword = passwordInput.type === "password";
            passwordInput.type = showPassword ? "text" : "password";
            toggleButton.textContent = showPassword ? "Ocultar" : "Mostrar";
            toggleButton.setAttribute("aria-pressed", String(showPassword));
        });
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        const supabaseUrl = form.dataset.supabaseUrl?.trim();
        const supabaseKey = form.dataset.supabaseKey?.trim();

        if (!supabaseUrl || !supabaseKey) {
            setFeedback(feedback, "Configura las variables públicas de Supabase en el archivo .env.");
            return;
        }

        if (!emailInput || !passwordInput) {
            setFeedback(feedback, "Faltan campos requeridos en el formulario.");
            return;
        }

        setSubmittingState(submitButton, true);
        setFeedback(feedback, "");

        try {
            const supabase = await getSupabaseClient(supabaseUrl, supabaseKey);

            const { error: signInError } = await supabase.auth.signInWithPassword({
                email: emailInput.value.trim(),
                password: passwordInput.value,
            });
            if (signInError) throw signInError;

            const { data: role, error: roleError } = await supabase.rpc("get_my_role");
            if (roleError) throw roleError;

            const destination = ROLE_ROUTES[role];
            if (!destination) {
                await supabase.auth.signOut();
                throw new Error("La cuenta inició sesión, pero no tiene un rol operativo asignado.");
            }

            window.location.assign(destination);
        } catch (error) {
            setFeedback(feedback, error?.message || "No fue posible iniciar sesión.");
            setSubmittingState(submitButton, false);
        }
    });
}

// Astro procesa las etiquetas <script> en cliente; ejecutar en DOMContentLoaded cubre carga diferida y post-load.
if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initLogin, { once: true });
    } else {
        initLogin();
    }
}