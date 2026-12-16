let clientPromise;

/** Reutiliza el cliente y la sesión de Supabase en todos los módulos del panel. */
export async function getSupabaseClient() {
  if (clientPromise) return clientPromise;

  const root = document.body;
  const url = root?.dataset.supabaseUrl?.trim();
  const key = root?.dataset.supabaseKey?.trim();

  if (!url || !key) {
    throw new Error("Falta configurar la conexión pública de Supabase.");
  }

  clientPromise = import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
    .then(({ createClient }) => createClient(url, key))
    .catch((error) => {
      clientPromise = null;
      throw error;
    });

  return clientPromise;
}
