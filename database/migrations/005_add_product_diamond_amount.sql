ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS diamond_amount INTEGER;

-- Preserve known legacy package quantities encoded in product names.
UPDATE public.products AS p
SET diamond_amount = substring(
  p.name FROM '([0-9]+)[[:space:]]*(?:[dD][iI][aA][mM][oO][nN][dD][sS]?|[аА][лЛ][мМ][аА][зЗ][а-яА-ЯёЁ]*)'
)::INTEGER
FROM public.categories AS c
WHERE p.category_id = c.id
  AND c.slug = 'free-fire-diamonds'
  AND p.diamond_amount IS NULL
  AND p.name ~ '[0-9]+[[:space:]]*(?:[dD][iI][aA][mM][oO][nN][dD][sS]?|[аА][лЛ][мМ][аА][зЗ][а-яА-ЯёЁ]*)';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_diamond_amount_positive'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_diamond_amount_positive
      CHECK (diamond_amount IS NULL OR diamond_amount > 0);
  END IF;
END
$$;
