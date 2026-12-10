INSERT INTO categories (name, slug, description, sort_order) VALUES
('Алмазы Free Fire', 'free-fire-diamonds', 'Выберите пакет алмазов для игры.', 1),
('Игровые аксессуары', 'gaming-accessories', 'Премиальные аксессуары для гейминга.', 2),
('Игровые услуги', 'gaming-services', 'Надёжные и полезные игровые услуги.', 3),
('Графический дизайн', 'graphic-design', 'Брендинг и услуги визуального дизайна.', 4),
('Монтаж видео', 'video-montage', 'Профессиональные услуги по монтажу видео.', 5)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO products (category_id, name, slug, description, price, status, stock, diamond_amount)
SELECT c.id, v.name, v.slug, v.description, v.price, 'active', 100, v.diamond_amount
FROM categories c
CROSS JOIN LATERAL (VALUES
  ('Free Fire 100 Diamond', 'free-fire-100-diamond', '100 алмаз пакети.', 165.00, 100),
  ('Free Fire 310 Diamond', 'free-fire-310-diamond', '310 алмаз пакети.', 410.00, 310),
  ('Free Fire 520 Diamond', 'free-fire-520-diamond', '520 алмаз пакети.', 650.00, 520)
) AS v(name, slug, description, price, diamond_amount)
WHERE c.slug = 'free-fire-diamonds'
ON CONFLICT (slug) DO NOTHING;
