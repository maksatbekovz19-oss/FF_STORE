INSERT INTO categories (name, slug, description, sort_order, is_active)
VALUES (
  'Алмазы Free Fire',
  'free-fire-diamonds',
  'Пакеты алмазов Free Fire.',
  1,
  TRUE
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order,
  is_active = TRUE,
  updated_at = NOW();
