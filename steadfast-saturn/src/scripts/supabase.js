let clientPromise;
let clientConfig;

/** Mantiene una sola instancia compartida de Supabase para toda la aplicación. */
export function getSupabaseClient(url, key) {
  const root = typeof document !== "undefined" ? document.body : null;
  const resolvedUrl = (url ?? root?.dataset.supabaseUrl ?? "").trim();
  const resolvedKey = (key ?? root?.dataset.supabaseKey ?? "").trim();

  if (!resolvedUrl || !resolvedKey) {
    return Promise.reject(new Error("Falta configurar PUBLIC_SUPABASE_URL y PUBLIC_SUPABASE_PUBLISHABLE_KEY."));
  }

  if (clientPromise) {
    if (clientConfig.url !== resolvedUrl || clientConfig.key !== resolvedKey) {
      return Promise.reject(new Error("Supabase ya fue inicializado con otra configuración."));
    }
    return clientPromise;
  }

  clientConfig = { url: resolvedUrl, key: resolvedKey };
  clientPromise = import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
    .then(({ createClient }) => createClient(resolvedUrl, resolvedKey))
    .catch((error) => {
      clientPromise = undefined;
      clientConfig = undefined;
      throw error;
    });

  return clientPromise;
}
