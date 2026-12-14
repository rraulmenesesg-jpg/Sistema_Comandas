BEGIN;

-- Carga inicial idempotente del catálogo que antes vivía en src/data/catalogo.js.
INSERT INTO public.categorias (nombre, activa)
VALUES
  ('Tacos', TRUE),
  ('Burritos', TRUE),
  ('Bebidas', TRUE)
ON CONFLICT (nombre) DO UPDATE
SET activa = EXCLUDED.activa;

-- Inserta solo productos inexistentes; conserva precios y registros ya administrados.
INSERT INTO public.platillos (categoria_id, nombre, precio, activo)
SELECT c.id, seed.nombre, seed.precio, TRUE
FROM (
  VALUES
    ('Tacos', 'Pastor', 25.00::NUMERIC),
    ('Tacos', 'Bistec', 30.00::NUMERIC),
    ('Tacos', 'Suadero', 30.00::NUMERIC),
    ('Tacos', 'Campechano', 32.00::NUMERIC),
    ('Tacos', 'Chorizo', 28.00::NUMERIC),
    ('Tacos', 'Tripa', 35.00::NUMERIC),
    ('Tacos', 'Cabeza', 32.00::NUMERIC),
    ('Tacos', 'Lengua', 38.00::NUMERIC),
    ('Tacos', 'Costilla', 36.00::NUMERIC),
    ('Tacos', 'Arrachera', 42.00::NUMERIC),
    ('Tacos', 'Gringa', 60.00::NUMERIC),
    ('Tacos', 'Quesadilla', 40.00::NUMERIC),
    ('Burritos', 'Burrito pastor', 70.00::NUMERIC),
    ('Burritos', 'Burrito bistec', 72.00::NUMERIC),
    ('Burritos', 'Burrito mixto', 78.00::NUMERIC),
    ('Bebidas', 'Agua de horchata', 25.00::NUMERIC),
    ('Bebidas', 'Agua de jamaica', 25.00::NUMERIC),
    ('Bebidas', 'Agua de tamarindo', 25.00::NUMERIC),
    ('Bebidas', 'Refresco', 28.00::NUMERIC),
    ('Bebidas', 'Agua mineral', 30.00::NUMERIC),
    ('Bebidas', 'Café de olla', 22.00::NUMERIC),
    ('Bebidas', 'Cerveza', 38.00::NUMERIC)
) AS seed(categoria, nombre, precio)
JOIN public.categorias AS c
  ON c.nombre = seed.categoria
WHERE NOT EXISTS (
  SELECT 1
  FROM public.platillos AS existing
  WHERE existing.categoria_id = c.id
    AND existing.nombre = seed.nombre
);

COMMIT;
