BEGIN;

-- Soporte de idempotencia por lote de pagos (1 movimiento simple o 2 en pago mixto).
ALTER TABLE public.pagos
  ADD COLUMN IF NOT EXISTS request_id UUID,
  ADD COLUMN IF NOT EXISTS movimiento_orden SMALLINT NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pagos_request_orden
  ON public.pagos (request_id, movimiento_orden)
  WHERE request_id IS NOT NULL;

-- La función trigger no debe ser invocable como RPC por anon/authenticated.
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- Crea comanda, partidas, modificadores y evento inicial de forma atómica.
-- Si no existe una jornada abierta (p. ej. tras un cierre), abre automáticamente una nueva.
CREATE OR REPLACE FUNCTION public.crear_comanda(
  p_idempotency_key UUID,
  p_tipo_orden TEXT,
  p_items JSONB,
  p_nombre_cliente TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_usuario_id BIGINT;
  v_tipo TEXT;
  v_existing public.comandas%ROWTYPE;
  v_jornada_id BIGINT;
  v_folio_jornada BIGINT;
  v_folio_diario INTEGER;
  v_comanda_id UUID;
  v_received_at TIMESTAMPTZ;
  v_total NUMERIC(12,2) := 0;
  v_item JSONB;
  v_platillo_id BIGINT;
  v_cantidad INTEGER;
  v_nota TEXT;
  v_platillo RECORD;
  v_subtotal NUMERIC(12,2);
  v_item_id BIGINT;
  v_mod TEXT;
  v_auto_abierta BOOLEAN := FALSE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  v_usuario_id := public.current_usuario_id();
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'El usuario autenticado no está activo o no tiene perfil operativo.';
  END IF;

  IF NOT (public.has_app_role('mesero') OR public.has_app_role('administrador')) THEN
    RAISE EXCEPTION 'No tienes permisos para crear comandas.';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Falta idempotency_key para crear la comanda.';
  END IF;

  v_tipo := COALESCE(NULLIF(btrim(p_tipo_orden), ''), 'general');
  IF v_tipo NOT IN ('general', 'llevar') THEN
    RAISE EXCEPTION 'Tipo de orden inválido: %', v_tipo;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La comanda debe incluir al menos un producto.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));

  SELECT *
  INTO v_existing
  FROM public.comandas
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.created_by <> v_usuario_id AND NOT public.has_app_role('administrador') THEN
      RAISE EXCEPTION 'Conflicto de idempotency_key con otra cuenta.';
    END IF;

    SELECT j.folio_jornada
    INTO v_folio_jornada
    FROM public.jornadas AS j
    WHERE j.id = v_existing.jornada_id;

    RETURN jsonb_build_object(
      'id', v_existing.id,
      'jornada_id', v_existing.jornada_id,
      'folio_jornada', v_folio_jornada,
      'folio_diario', v_existing.folio_diario,
      'tipo_orden', v_existing.tipo_orden,
      'estado_operativo', v_existing.estado_operativo,
      'estado_pago', v_existing.estado_pago,
      'total', v_existing.total,
      'received_at', v_existing.received_at,
      'already_exists', TRUE,
      'jornada_auto_abierta', FALSE
    );
  END IF;

  -- Serializa apertura de jornada y asignación de folio diario por jornada.
  PERFORM pg_advisory_xact_lock(9021001);

  SELECT j.id, j.folio_jornada
  INTO v_jornada_id, v_folio_jornada
  FROM public.jornadas AS j
  WHERE j.estado = 'abierta'
  LIMIT 1
  FOR UPDATE;

  IF v_jornada_id IS NULL THEN
    INSERT INTO public.jornadas (estado)
    VALUES ('abierta')
    RETURNING id, folio_jornada INTO v_jornada_id, v_folio_jornada;
    v_auto_abierta := TRUE;
  END IF;

  SELECT COALESCE(MAX(c.folio_diario), 0) + 1
  INTO v_folio_diario
  FROM public.comandas AS c
  WHERE c.jornada_id = v_jornada_id;

  v_comanda_id := gen_random_uuid();

  -- Calcula el total en servidor usando precios vigentes del catálogo activo.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_platillo_id := NULLIF(btrim(COALESCE(v_item->>'platillo_id', '')), '')::BIGINT;
    v_cantidad := COALESCE((v_item->>'cantidad')::INTEGER, 0);

    IF v_platillo_id IS NULL OR v_cantidad <= 0 THEN
      RAISE EXCEPTION 'Cada partida debe incluir platillo_id válido y cantidad mayor a cero.';
    END IF;

    SELECT p.id, p.precio
    INTO v_platillo
    FROM public.platillos AS p
    JOIN public.categorias AS cat ON cat.id = p.categoria_id
    WHERE p.id = v_platillo_id
      AND p.activo = TRUE
      AND cat.activa = TRUE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'El platillo % no existe o no está activo.', v_platillo_id;
    END IF;

    v_total := v_total + ROUND(v_platillo.precio * v_cantidad, 2);
  END LOOP;

  INSERT INTO public.comandas (
    id,
    jornada_id,
    folio_diario,
    nombre_cliente,
    tipo_orden,
    estado_operativo,
    estado_pago,
    total,
    captured_at,
    created_by,
    idempotency_key
  )
  VALUES (
    v_comanda_id,
    v_jornada_id,
    v_folio_diario,
    NULLIF(btrim(COALESCE(p_nombre_cliente, '')), ''),
    v_tipo,
    'en_cola',
    'pendiente',
    v_total,
    NOW(),
    v_usuario_id,
    p_idempotency_key
  )
  RETURNING received_at INTO v_received_at;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_platillo_id := (v_item->>'platillo_id')::BIGINT;
    v_cantidad := (v_item->>'cantidad')::INTEGER;
    v_nota := NULLIF(btrim(COALESCE(v_item->>'nota', '')), '');

    SELECT p.id, p.nombre, p.precio, cat.nombre AS categoria_nombre
    INTO v_platillo
    FROM public.platillos AS p
    JOIN public.categorias AS cat ON cat.id = p.categoria_id
    WHERE p.id = v_platillo_id;

    v_subtotal := ROUND(v_platillo.precio * v_cantidad, 2);

    INSERT INTO public.items_comanda (
      comanda_id,
      platillo_id,
      nombre_producto_historico,
      categoria_historica,
      cantidad,
      precio_unitario,
      subtotal,
      notas
    )
    VALUES (
      v_comanda_id,
      v_platillo.id,
      v_platillo.nombre,
      v_platillo.categoria_nombre,
      v_cantidad,
      v_platillo.precio,
      v_subtotal,
      v_nota
    )
    RETURNING id INTO v_item_id;

    IF v_item ? 'modificadores' AND jsonb_typeof(v_item->'modificadores') = 'array' THEN
      FOR v_mod IN SELECT btrim(value) FROM jsonb_array_elements_text(v_item->'modificadores')
      LOOP
        IF length(v_mod) > 0 THEN
          INSERT INTO public.modificadores_item (item_id, nombre)
          VALUES (v_item_id, left(v_mod, 80));
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  INSERT INTO public.comanda_eventos (
    comanda_id,
    actor_id,
    tipo_evento,
    estado_anterior,
    estado_nuevo,
    metadata
  )
  VALUES (
    v_comanda_id,
    v_usuario_id,
    'comanda_creada',
    NULL,
    'en_cola',
    jsonb_build_object(
      'jornada_id', v_jornada_id,
      'folio_jornada', v_folio_jornada,
      'folio_diario', v_folio_diario,
      'total', v_total,
      'jornada_auto_abierta', v_auto_abierta
    )
  );

  RETURN jsonb_build_object(
    'id', v_comanda_id,
    'jornada_id', v_jornada_id,
    'folio_jornada', v_folio_jornada,
    'folio_diario', v_folio_diario,
    'tipo_orden', v_tipo,
    'estado_operativo', 'en_cola',
    'estado_pago', 'pendiente',
    'total', v_total,
    'received_at', v_received_at,
    'already_exists', FALSE,
    'jornada_auto_abierta', v_auto_abierta
  );
END;
$$;

-- Registra 1 o 2 movimientos de pago en una sola transacción y actualiza estado_pago.
CREATE OR REPLACE FUNCTION public.registrar_pago_comanda(
  p_comanda_id UUID,
  p_movimientos JSONB,
  p_request_id UUID DEFAULT NULL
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
  v_existing_comanda_id UUID;
  v_pagado_previo NUMERIC(12,2);
  v_saldo_anterior NUMERIC(12,2);
  v_saldo_disponible NUMERIC(12,2);
  v_mov JSONB;
  v_idx INTEGER := 0;
  v_metodo TEXT;
  v_importe_solicitado NUMERIC(12,2);
  v_efectivo_recibido NUMERIC(12,2);
  v_verificacion BOOLEAN;
  v_referencia TEXT;
  v_importe_aplicado NUMERIC(12,2);
  v_cambio NUMERIC(12,2);
  v_cambio_total NUMERIC(12,2) := 0;
  v_aplicado_lote NUMERIC(12,2) := 0;
  v_total_pagado NUMERIC(12,2);
  v_saldo_restante NUMERIC(12,2);
  v_estado_anterior TEXT;
  v_estado_nuevo TEXT;
  v_count INTEGER;
  v_no_efectivo_total NUMERIC(12,2) := 0;
  v_efectivo_idx INTEGER := 0;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  v_usuario_id := public.current_usuario_id();
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'El usuario autenticado no está activo o no tiene perfil operativo.';
  END IF;

  IF NOT (public.has_app_role('mesero') OR public.has_app_role('administrador')) THEN
    RAISE EXCEPTION 'No tienes permisos para registrar pagos.';
  END IF;

  IF p_comanda_id IS NULL THEN
    RAISE EXCEPTION 'Falta el identificador de la comanda.';
  END IF;

  IF p_movimientos IS NULL OR jsonb_typeof(p_movimientos) <> 'array' THEN
    RAISE EXCEPTION 'Los movimientos de pago deben enviarse como arreglo.';
  END IF;

  v_count := jsonb_array_length(p_movimientos);
  IF v_count < 1 OR v_count > 2 THEN
    RAISE EXCEPTION 'Se requieren 1 o 2 movimientos por registro de pago.';
  END IF;

  SELECT *
  INTO v_comanda
  FROM public.comandas
  WHERE id = p_comanda_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Comanda no encontrada.';
  END IF;

  IF v_comanda.created_by <> v_usuario_id AND NOT public.has_app_role('administrador') THEN
    RAISE EXCEPTION 'No tienes permisos para cobrar esta comanda.';
  END IF;

  IF v_comanda.estado_operativo = 'cancelada' THEN
    RAISE EXCEPTION 'No se puede cobrar una comanda cancelada.';
  END IF;

  IF p_request_id IS NOT NULL THEN
    SELECT p.comanda_id
    INTO v_existing_comanda_id
    FROM public.pagos AS p
    WHERE p.request_id = p_request_id
    LIMIT 1;

    IF FOUND THEN
      IF v_existing_comanda_id <> p_comanda_id THEN
        RAISE EXCEPTION 'Conflicto de request_id con otra comanda.';
      END IF;

      SELECT COALESCE(SUM(importe), 0)
      INTO v_total_pagado
      FROM public.pagos
      WHERE comanda_id = p_comanda_id;

      SELECT COALESCE(SUM(importe), 0), COALESCE(SUM(cambio_entregado), 0)
      INTO v_aplicado_lote, v_cambio_total
      FROM public.pagos
      WHERE comanda_id = p_comanda_id AND request_id = p_request_id;

      v_saldo_restante := GREATEST(0, ROUND(v_comanda.total - v_total_pagado, 2));

      RETURN jsonb_build_object(
        'comanda_id', v_comanda.id,
        'folio_diario', v_comanda.folio_diario,
        'total', v_comanda.total,
        'pagado_lote', v_aplicado_lote,
        'total_pagado', v_total_pagado,
        'saldo_restante', v_saldo_restante,
        'cambio_entregado', v_cambio_total,
        'estado_pago', v_comanda.estado_pago,
        'already_exists', TRUE
      );
    END IF;
  END IF;

  SELECT COALESCE(SUM(importe), 0)
  INTO v_pagado_previo
  FROM public.pagos
  WHERE comanda_id = p_comanda_id;

  v_saldo_anterior := ROUND(v_comanda.total - v_pagado_previo, 2);
  IF v_saldo_anterior <= 0 OR v_comanda.estado_pago = 'pagada' THEN
    RAISE EXCEPTION 'Esta comanda ya se encuentra liquidada.';
  END IF;

  FOR v_mov IN SELECT value FROM jsonb_array_elements(p_movimientos)
  LOOP
    v_idx := v_idx + 1;
    v_metodo := btrim(COALESCE(v_mov->>'metodo', ''));
    IF v_metodo NOT IN ('efectivo', 'transferencia', 'tarjeta') THEN
      RAISE EXCEPTION 'Método de pago inválido: %', v_metodo;
    END IF;

    IF v_metodo = 'efectivo' THEN
      IF v_efectivo_idx > 0 THEN
        RAISE EXCEPTION 'Solo se permite un movimiento en efectivo por registro.';
      END IF;
      v_efectivo_idx := v_idx;
    ELSE
      v_importe_solicitado := ROUND(COALESCE((v_mov->>'importe')::NUMERIC, 0), 2);
      v_verificacion := COALESCE((v_mov->>'verificacion_manual')::BOOLEAN, FALSE);
      IF v_importe_solicitado <= 0 THEN
        RAISE EXCEPTION 'El importe para % debe ser mayor a cero.', v_metodo;
      END IF;
      IF NOT v_verificacion THEN
        RAISE EXCEPTION 'Debes confirmar manualmente el pago por %.', v_metodo;
      END IF;
      v_no_efectivo_total := v_no_efectivo_total + v_importe_solicitado;
    END IF;
  END LOOP;

  IF v_no_efectivo_total > v_saldo_anterior THEN
    RAISE EXCEPTION 'El importe electrónico ($%) excede el saldo pendiente ($%).', v_no_efectivo_total, v_saldo_anterior;
  END IF;

  v_saldo_disponible := ROUND(v_saldo_anterior - v_no_efectivo_total, 2);
  v_idx := 0;

  FOR v_mov IN SELECT value FROM jsonb_array_elements(p_movimientos)
  LOOP
    v_idx := v_idx + 1;
    v_metodo := btrim(v_mov->>'metodo');
    v_importe_solicitado := ROUND(COALESCE((v_mov->>'importe')::NUMERIC, 0), 2);
    v_verificacion := COALESCE((v_mov->>'verificacion_manual')::BOOLEAN, FALSE);
    v_referencia := NULLIF(btrim(COALESCE(v_mov->>'referencia', '')), '');

    IF v_metodo = 'efectivo' THEN
      v_efectivo_recibido := ROUND(COALESCE((v_mov->>'efectivo_recibido')::NUMERIC, v_importe_solicitado), 2);
      IF v_efectivo_recibido <= 0 THEN
        RAISE EXCEPTION 'El efectivo recibido debe ser mayor a cero.';
      END IF;
      IF v_saldo_disponible <= 0 THEN
        RAISE EXCEPTION 'El monto electrónico ya cubre todo el saldo; no se puede aplicar efectivo adicional.';
      END IF;
      v_importe_aplicado := LEAST(v_efectivo_recibido, v_saldo_disponible);
      v_cambio := ROUND(v_efectivo_recibido - v_importe_aplicado, 2);
    ELSE
      v_efectivo_recibido := NULL;
      v_importe_aplicado := v_importe_solicitado;
      v_cambio := 0;
    END IF;

    INSERT INTO public.pagos (
      comanda_id,
      metodo,
      importe,
      efectivo_recibido,
      cambio_entregado,
      verificacion_manual,
      referencia,
      registrado_por,
      request_id,
      movimiento_orden
    )
    VALUES (
      p_comanda_id,
      v_metodo,
      v_importe_aplicado,
      v_efectivo_recibido,
      v_cambio,
      v_verificacion,
      v_referencia,
      v_usuario_id,
      p_request_id,
      v_idx
    );

    v_aplicado_lote := v_aplicado_lote + v_importe_aplicado;
    v_cambio_total := v_cambio_total + v_cambio;
  END LOOP;

  v_total_pagado := ROUND(v_pagado_previo + v_aplicado_lote, 2);
  v_saldo_restante := GREATEST(0, ROUND(v_comanda.total - v_total_pagado, 2));
  v_estado_anterior := v_comanda.estado_pago;
  v_estado_nuevo := CASE WHEN v_saldo_restante <= 0 THEN 'pagada' ELSE 'parcial' END;

  UPDATE public.comandas
  SET estado_pago = v_estado_nuevo
  WHERE id = p_comanda_id;

  INSERT INTO public.comanda_eventos (
    comanda_id,
    actor_id,
    tipo_evento,
    estado_anterior,
    estado_nuevo,
    metadata
  )
  VALUES (
    p_comanda_id,
    v_usuario_id,
    CASE WHEN v_estado_nuevo = 'pagada' THEN 'pago_completado' ELSE 'pago_parcial' END,
    v_estado_anterior,
    v_estado_nuevo,
    jsonb_build_object(
      'request_id', p_request_id,
      'pagado_lote', v_aplicado_lote,
      'total_pagado', v_total_pagado,
      'saldo_restante', v_saldo_restante,
      'cambio_entregado', v_cambio_total
    )
  );

  RETURN jsonb_build_object(
    'comanda_id', v_comanda.id,
    'folio_diario', v_comanda.folio_diario,
    'total', v_comanda.total,
    'pagado_lote', v_aplicado_lote,
    'total_pagado', v_total_pagado,
    'saldo_restante', v_saldo_restante,
    'cambio_entregado', v_cambio_total,
    'estado_pago', v_estado_nuevo,
    'already_exists', FALSE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.crear_comanda(UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.registrar_pago_comanda(UUID, JSONB, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crear_comanda(UUID, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_pago_comanda(UUID, JSONB, UUID) TO authenticated;

COMMIT;
