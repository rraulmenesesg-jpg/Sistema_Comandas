BEGIN;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['comandas', 'jornadas', 'pagos']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END $$;

DROP POLICY IF EXISTS comandas_select_taquero_historial ON public.comandas;
CREATE POLICY comandas_select_taquero_historial ON public.comandas
FOR SELECT TO authenticated
USING (
  public.has_app_role('taquero')
  AND estado_operativo IN ('en_cola', 'en_preparacion', 'lista', 'entregada', 'cancelada')
);

CREATE OR REPLACE FUNCTION public.avanzar_estado_comanda_cocina(
  p_comanda_id UUID,
  p_nuevo_estado TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_usuario_id BIGINT;
  v_comanda public.comandas%ROWTYPE;
  v_is_admin BOOLEAN;
  v_is_taquero BOOLEAN;
  v_is_mesero BOOLEAN;
  v_prep_at TIMESTAMPTZ;
  v_ready_at TIMESTAMPTZ;
  v_delivered_at TIMESTAMPTZ;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sesión no autenticada.'; END IF;
  v_usuario_id := public.current_usuario_id();
  IF v_usuario_id IS NULL THEN RAISE EXCEPTION 'El usuario autenticado no está activo o no tiene perfil operativo.'; END IF;

  v_is_admin := public.has_app_role('administrador');
  v_is_taquero := public.has_app_role('taquero');
  v_is_mesero := public.has_app_role('mesero');
  IF NOT (v_is_admin OR v_is_taquero OR v_is_mesero) THEN
    RAISE EXCEPTION 'No tienes permisos para actualizar el estado operativo.';
  END IF;
  IF p_nuevo_estado NOT IN ('en_preparacion', 'lista', 'entregada') THEN
    RAISE EXCEPTION 'Estado destino inválido: %', p_nuevo_estado;
  END IF;

  SELECT * INTO v_comanda FROM public.comandas WHERE id = p_comanda_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Comanda no encontrada.'; END IF;

  IF v_is_mesero AND NOT (v_is_admin OR v_is_taquero) THEN
    IF v_comanda.created_by <> v_usuario_id OR p_nuevo_estado <> 'entregada' THEN
      RAISE EXCEPTION 'El mesero solo puede confirmar entrega de sus propias comandas listas.';
    END IF;
  END IF;
  IF v_comanda.estado_operativo = 'cancelada' THEN RAISE EXCEPTION 'La comanda está cancelada.'; END IF;

  IF NOT (
    (v_comanda.estado_operativo = 'en_cola' AND p_nuevo_estado IN ('en_preparacion', 'lista'))
    OR (v_comanda.estado_operativo = 'en_preparacion' AND p_nuevo_estado = 'lista')
    OR (v_comanda.estado_operativo = 'lista' AND p_nuevo_estado = 'entregada')
  ) THEN
    RAISE EXCEPTION 'Transición operativa inválida: % -> %', v_comanda.estado_operativo, p_nuevo_estado;
  END IF;

  v_prep_at := COALESCE(v_comanda.preparation_started_at, CASE WHEN p_nuevo_estado IN ('en_preparacion', 'lista') THEN NOW() ELSE NULL END);
  v_ready_at := CASE WHEN p_nuevo_estado = 'lista' THEN NOW() ELSE v_comanda.ready_at END;
  v_delivered_at := CASE WHEN p_nuevo_estado = 'entregada' THEN NOW() ELSE v_comanda.delivered_at END;

  UPDATE public.comandas
  SET estado_operativo = p_nuevo_estado, preparation_started_at = v_prep_at, ready_at = v_ready_at, delivered_at = v_delivered_at
  WHERE id = p_comanda_id;

  INSERT INTO public.comanda_eventos (comanda_id, actor_id, tipo_evento, estado_anterior, estado_nuevo, metadata)
  VALUES (p_comanda_id, v_usuario_id, 'cambio_estado_operativo', v_comanda.estado_operativo, p_nuevo_estado, jsonb_build_object('folio_diario', v_comanda.folio_diario));

  RETURN jsonb_build_object('id', v_comanda.id, 'folio_diario', v_comanda.folio_diario, 'estado_anterior', v_comanda.estado_operativo, 'estado_operativo', p_nuevo_estado, 'preparation_started_at', v_prep_at, 'ready_at', v_ready_at, 'delivered_at', v_delivered_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.cancelar_comanda(p_comanda_id UUID, p_motivo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_usuario_id BIGINT;
  v_comanda public.comandas%ROWTYPE;
  v_motivo TEXT;
  v_cancelled_at TIMESTAMPTZ;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sesión no autenticada.'; END IF;
  v_usuario_id := public.current_usuario_id();
  IF v_usuario_id IS NULL THEN RAISE EXCEPTION 'El usuario autenticado no está activo o no tiene perfil operativo.'; END IF;
  IF NOT (public.has_app_role('mesero') OR public.has_app_role('administrador')) THEN
    RAISE EXCEPTION 'No tienes permisos para cancelar comandas.';
  END IF;

  v_motivo := NULLIF(btrim(COALESCE(p_motivo, '')), '');
  IF v_motivo IS NULL THEN RAISE EXCEPTION 'Debes capturar un motivo de cancelación.'; END IF;

  SELECT * INTO v_comanda FROM public.comandas WHERE id = p_comanda_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Comanda no encontrada.'; END IF;
  IF v_comanda.created_by <> v_usuario_id AND NOT public.has_app_role('administrador') THEN
    RAISE EXCEPTION 'No tienes permisos para cancelar esta comanda.';
  END IF;
  IF v_comanda.estado_operativo = 'cancelada' THEN RAISE EXCEPTION 'La comanda ya fue cancelada.'; END IF;
  IF v_comanda.estado_operativo = 'entregada' THEN RAISE EXCEPTION 'No se puede cancelar una comanda ya entregada.'; END IF;
  IF v_comanda.estado_pago <> 'pendiente' OR EXISTS (SELECT 1 FROM public.pagos WHERE comanda_id = p_comanda_id) THEN
    RAISE EXCEPTION 'No se puede cancelar una comanda que ya tiene pagos registrados.';
  END IF;

  v_cancelled_at := NOW();
  UPDATE public.comandas
  SET estado_operativo = 'cancelada', cancelled_at = v_cancelled_at, cancellation_reason = v_motivo
  WHERE id = p_comanda_id;

  INSERT INTO public.comanda_eventos (comanda_id, actor_id, tipo_evento, estado_anterior, estado_nuevo, motivo, metadata)
  VALUES (p_comanda_id, v_usuario_id, 'comanda_cancelada', v_comanda.estado_operativo, 'cancelada', v_motivo, jsonb_build_object('folio_diario', v_comanda.folio_diario));

  RETURN jsonb_build_object('id', v_comanda.id, 'folio_diario', v_comanda.folio_diario, 'estado_operativo', 'cancelada', 'cancelled_at', v_cancelled_at, 'cancellation_reason', v_motivo);
END;
$$;

CREATE OR REPLACE FUNCTION public.modificar_comanda(
  p_comanda_id UUID,
  p_items JSONB,
  p_motivo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_usuario_id BIGINT;
  v_comanda public.comandas%ROWTYPE;
  v_pos INTEGER;
  v_motivo TEXT;
  v_item JSONB;
  v_platillo_id BIGINT;
  v_cantidad INTEGER;
  v_nota TEXT;
  v_platillo RECORD;
  v_total NUMERIC(12,2) := 0;
  v_subtotal NUMERIC(12,2);
  v_item_id BIGINT;
  v_mod TEXT;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sesión no autenticada.'; END IF;
  v_usuario_id := public.current_usuario_id();
  IF v_usuario_id IS NULL THEN RAISE EXCEPTION 'El usuario autenticado no está activo o no tiene perfil operativo.'; END IF;
  IF NOT (public.has_app_role('mesero') OR public.has_app_role('administrador')) THEN
    RAISE EXCEPTION 'No tienes permisos para modificar comandas.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La comanda debe conservar al menos un producto.';
  END IF;

  SELECT * INTO v_comanda FROM public.comandas WHERE id = p_comanda_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Comanda no encontrada.'; END IF;
  IF v_comanda.created_by <> v_usuario_id AND NOT public.has_app_role('administrador') THEN
    RAISE EXCEPTION 'No tienes permisos para modificar esta comanda.';
  END IF;
  IF v_comanda.estado_pago <> 'pendiente' THEN
    RAISE EXCEPTION 'No se puede modificar una comanda con pagos registrados.';
  END IF;

  v_motivo := NULLIF(btrim(COALESCE(p_motivo, '')), '');

  PERFORM 1
  FROM public.comandas
  WHERE jornada_id = v_comanda.jornada_id
    AND estado_operativo IN ('en_cola', 'en_preparacion')
  FOR UPDATE;

  WITH cola AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY received_at ASC, id ASC) AS pos
    FROM public.comandas
    WHERE jornada_id = v_comanda.jornada_id
      AND estado_operativo IN ('en_cola', 'en_preparacion')
  )
  SELECT pos INTO v_pos FROM cola WHERE id = p_comanda_id;

  IF v_comanda.estado_operativo NOT IN ('en_cola', 'en_preparacion') OR v_pos IS NULL OR v_pos <= 2 THEN
    INSERT INTO public.comanda_eventos (comanda_id, actor_id, tipo_evento, estado_anterior, estado_nuevo, motivo, metadata)
    VALUES (p_comanda_id, v_usuario_id, 'modificacion_rechazada', v_comanda.estado_operativo, v_comanda.estado_operativo, COALESCE(v_motivo, 'Comanda en posición 1 o 2 o ya preparada.'), jsonb_build_object('folio_diario', v_comanda.folio_diario, 'posicion_cola', v_pos));

    RETURN jsonb_build_object('accepted', FALSE, 'id', v_comanda.id, 'folio_diario', v_comanda.folio_diario, 'posicion_cola', v_pos, 'reason', 'Está en posición 1 o 2 de plancha o ya fue marcada como lista: ya no se puede modificar.');
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_platillo_id := NULLIF(btrim(COALESCE(v_item->>'platillo_id', '')), '')::BIGINT;
    v_cantidad := COALESCE((v_item->>'cantidad')::INTEGER, 0);
    IF v_platillo_id IS NULL OR v_cantidad <= 0 THEN
      RAISE EXCEPTION 'Cada partida debe incluir platillo_id válido y cantidad mayor a cero.';
    END IF;
    SELECT p.id, p.precio INTO v_platillo
    FROM public.platillos AS p
    JOIN public.categorias AS cat ON cat.id = p.categoria_id
    WHERE p.id = v_platillo_id AND p.activo = TRUE AND cat.activa = TRUE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El platillo % no existe o no está activo.', v_platillo_id; END IF;
    v_total := v_total + ROUND(v_platillo.precio * v_cantidad, 2);
  END LOOP;

  DELETE FROM public.items_comanda WHERE comanda_id = p_comanda_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_platillo_id := (v_item->>'platillo_id')::BIGINT;
    v_cantidad := (v_item->>'cantidad')::INTEGER;
    v_nota := NULLIF(btrim(COALESCE(v_item->>'nota', '')), '');
    SELECT p.id, p.nombre, p.precio, cat.nombre AS categoria_nombre INTO v_platillo
    FROM public.platillos AS p
    JOIN public.categorias AS cat ON cat.id = p.categoria_id
    WHERE p.id = v_platillo_id;

    v_subtotal := ROUND(v_platillo.precio * v_cantidad, 2);
    INSERT INTO public.items_comanda (comanda_id, platillo_id, nombre_producto_historico, categoria_historica, cantidad, precio_unitario, subtotal, notas)
    VALUES (p_comanda_id, v_platillo.id, v_platillo.nombre, v_platillo.categoria_nombre, v_cantidad, v_platillo.precio, v_subtotal, v_nota)
    RETURNING id INTO v_item_id;

    IF v_item ? 'modificadores' AND jsonb_typeof(v_item->'modificadores') = 'array' THEN
      FOR v_mod IN SELECT btrim(value) FROM jsonb_array_elements_text(v_item->'modificadores')
      LOOP
        IF length(v_mod) > 0 THEN
          INSERT INTO public.modificadores_item (item_id, nombre) VALUES (v_item_id, left(v_mod, 80));
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  UPDATE public.comandas SET total = v_total WHERE id = p_comanda_id;

  INSERT INTO public.comanda_eventos (comanda_id, actor_id, tipo_evento, estado_anterior, estado_nuevo, motivo, metadata)
  VALUES (p_comanda_id, v_usuario_id, 'comanda_modificada', v_comanda.estado_operativo, v_comanda.estado_operativo, v_motivo, jsonb_build_object('folio_diario', v_comanda.folio_diario, 'total_anterior', v_comanda.total, 'total_nuevo', v_total, 'posicion_cola', v_pos));

  RETURN jsonb_build_object('accepted', TRUE, 'id', v_comanda.id, 'folio_diario', v_comanda.folio_diario, 'total', v_total, 'posicion_cola', v_pos);
END;
$$;

CREATE OR REPLACE FUNCTION public.cerrar_jornada_actual()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_usuario_id BIGINT;
  v_jornada public.jornadas%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sesión no autenticada.'; END IF;
  v_usuario_id := public.current_usuario_id();
  IF v_usuario_id IS NULL OR NOT public.has_app_role('administrador') THEN
    RAISE EXCEPTION 'Solo el administrador puede cerrar la jornada.';
  END IF;

  PERFORM pg_advisory_xact_lock(9021001);

  SELECT * INTO v_jornada FROM public.jornadas WHERE estado = 'abierta' ORDER BY id DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No hay una jornada abierta para cerrar.'; END IF;

  UPDATE public.jornadas
  SET estado = 'cerrada', cerrada_at = v_now, cerrada_por = v_usuario_id, resumen_generado_at = v_now
  WHERE id = v_jornada.id;

  INSERT INTO public.resumen_jornada_categoria (jornada_id, categoria_nombre, unidades, total_ventas)
  SELECT v_jornada.id, ic.categoria_historica, SUM(ic.cantidad)::INTEGER, COALESCE(SUM(ic.subtotal), 0)::NUMERIC(12,2)
  FROM public.items_comanda AS ic
  JOIN public.comandas AS c ON c.id = ic.comanda_id
  WHERE c.jornada_id = v_jornada.id AND c.estado_operativo <> 'cancelada'
  GROUP BY ic.categoria_historica
  ON CONFLICT (jornada_id, categoria_nombre) DO UPDATE
  SET unidades = EXCLUDED.unidades, total_ventas = EXCLUDED.total_ventas;

  INSERT INTO public.resumen_jornada_producto (jornada_id, platillo_id, nombre_producto_historico, categoria_historica, unidades, total_ventas)
  SELECT v_jornada.id, MAX(ic.platillo_id), ic.nombre_producto_historico, ic.categoria_historica, SUM(ic.cantidad)::INTEGER, COALESCE(SUM(ic.subtotal), 0)::NUMERIC(12,2)
  FROM public.items_comanda AS ic
  JOIN public.comandas AS c ON c.id = ic.comanda_id
  WHERE c.jornada_id = v_jornada.id AND c.estado_operativo <> 'cancelada'
  GROUP BY ic.nombre_producto_historico, ic.categoria_historica
  ON CONFLICT (jornada_id, nombre_producto_historico, categoria_historica) DO UPDATE
  SET platillo_id = EXCLUDED.platillo_id, unidades = EXCLUDED.unidades, total_ventas = EXCLUDED.total_ventas;

  RETURN jsonb_build_object('jornada_id', v_jornada.id, 'folio_jornada', v_jornada.folio_jornada, 'iniciada_at', v_jornada.iniciada_at, 'cerrada_at', v_now);
END;
$$;

CREATE OR REPLACE FUNCTION public.obtener_resumen_jornada(p_jornada_id BIGINT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_jornada public.jornadas%ROWTYPE;
  v_vendido NUMERIC(12,2);
  v_cobrado NUMERIC(12,2);
  v_activas INTEGER;
  v_canceladas INTEGER;
  v_cats JSONB;
  v_metodos JSONB;
  v_prods JSONB;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR NOT public.has_app_role('administrador') THEN
    RAISE EXCEPTION 'Solo el administrador puede consultar resúmenes financieros.';
  END IF;

  IF p_jornada_id IS NOT NULL THEN
    SELECT * INTO v_jornada FROM public.jornadas WHERE id = p_jornada_id;
  ELSE
    SELECT * INTO v_jornada FROM public.jornadas ORDER BY id DESC LIMIT 1;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT
    COALESCE(SUM(CASE WHEN c.estado_operativo <> 'cancelada' THEN c.total ELSE 0 END), 0),
    COUNT(*) FILTER (WHERE c.estado_operativo <> 'cancelada'),
    COUNT(*) FILTER (WHERE c.estado_operativo = 'cancelada')
  INTO v_vendido, v_activas, v_canceladas
  FROM public.comandas AS c WHERE c.jornada_id = v_jornada.id;

  SELECT COALESCE(SUM(p.importe), 0) INTO v_cobrado
  FROM public.pagos AS p JOIN public.comandas AS c ON c.id = p.comanda_id
  WHERE c.jornada_id = v_jornada.id;

  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.total_ventas DESC), '[]'::jsonb) INTO v_cats
  FROM (
    SELECT ic.categoria_historica AS categoria, SUM(ic.cantidad)::INTEGER AS unidades, COALESCE(SUM(ic.subtotal), 0)::NUMERIC(12,2) AS total_ventas
    FROM public.items_comanda AS ic JOIN public.comandas AS c ON c.id = ic.comanda_id
    WHERE c.jornada_id = v_jornada.id AND c.estado_operativo <> 'cancelada'
    GROUP BY ic.categoria_historica
  ) AS t;

  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.total_cobrado DESC), '[]'::jsonb) INTO v_metodos
  FROM (
    SELECT p.metodo, COALESCE(SUM(p.importe), 0)::NUMERIC(12,2) AS total_cobrado
    FROM public.pagos AS p JOIN public.comandas AS c ON c.id = p.comanda_id
    WHERE c.jornada_id = v_jornada.id
    GROUP BY p.metodo
  ) AS t;

  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.unidades DESC, t.total_ventas DESC), '[]'::jsonb) INTO v_prods
  FROM (
    SELECT ic.nombre_producto_historico AS nombre, ic.categoria_historica AS categoria, SUM(ic.cantidad)::INTEGER AS unidades, COALESCE(SUM(ic.subtotal), 0)::NUMERIC(12,2) AS total_ventas
    FROM public.items_comanda AS ic JOIN public.comandas AS c ON c.id = ic.comanda_id
    WHERE c.jornada_id = v_jornada.id AND c.estado_operativo <> 'cancelada'
    GROUP BY ic.nombre_producto_historico, ic.categoria_historica
  ) AS t;

  RETURN jsonb_build_object(
    'jornada', jsonb_build_object('id', v_jornada.id, 'folio_jornada', v_jornada.folio_jornada, 'iniciada_at', v_jornada.iniciada_at, 'cerrada_at', v_jornada.cerrada_at, 'estado', v_jornada.estado),
    'totales', jsonb_build_object('vendido', v_vendido, 'cobrado', v_cobrado, 'comandas_activas', v_activas, 'comandas_canceladas', v_canceladas),
    'por_categoria', v_cats,
    'por_metodo', v_metodos,
    'por_producto', v_prods
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.obtener_historial_jornadas(p_limit INTEGER DEFAULT 30)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_res JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_app_role('administrador') THEN
    RAISE EXCEPTION 'Solo el administrador puede consultar el historial de jornadas.';
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_res
  FROM (
    SELECT
      j.id, j.folio_jornada, j.iniciada_at, j.cerrada_at, j.estado,
      COALESCE((SELECT SUM(c.total) FROM public.comandas AS c WHERE c.jornada_id = j.id AND c.estado_operativo <> 'cancelada'), 0)::NUMERIC(12,2) AS vendido,
      COALESCE((SELECT SUM(p.importe) FROM public.pagos AS p JOIN public.comandas AS c ON c.id = p.comanda_id WHERE c.jornada_id = j.id), 0)::NUMERIC(12,2) AS cobrado,
      (SELECT COUNT(*) FROM public.comandas AS c WHERE c.jornada_id = j.id AND c.estado_operativo <> 'cancelada')::INTEGER AS comandas
    FROM public.jornadas AS j
    ORDER BY j.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
  ) AS t;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.avanzar_estado_comanda_cocina(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancelar_comanda(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.modificar_comanda(UUID, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cerrar_jornada_actual() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obtener_resumen_jornada(BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obtener_historial_jornadas(INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.avanzar_estado_comanda_cocina(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancelar_comanda(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.modificar_comanda(UUID, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_jornada_actual() TO authenticated;
GRANT EXECUTE ON FUNCTION public.obtener_resumen_jornada(BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obtener_historial_jornadas(INTEGER) TO authenticated;

COMMIT;
