ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS checkout_idempotency_key UUID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_checkout_idempotency_key
  ON public.orders(checkout_idempotency_key)
  WHERE checkout_idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  from_status VARCHAR(24) CHECK (from_status IS NULL OR from_status IN ('pending', 'paid', 'processing', 'completed', 'cancelled', 'failed')),
  to_status VARCHAR(24) NOT NULL CHECK (to_status IN ('pending', 'paid', 'processing', 'completed', 'cancelled', 'failed')),
  actor_type VARCHAR(24) NOT NULL CHECK (actor_type IN ('checkout', 'admin', 'migration_baseline')),
  actor_admin_id UUID REFERENCES public.admins(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((actor_type = 'admin' AND actor_admin_id IS NOT NULL) OR (actor_type <> 'admin' AND actor_admin_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_changed
  ON public.order_status_history(order_id, changed_at DESC);

INSERT INTO public.order_status_history(order_id, from_status, to_status, actor_type, changed_at)
SELECT o.id, NULL, o.status, 'migration_baseline', o.created_at
FROM public.orders AS o
WHERE NOT EXISTS (
  SELECT 1 FROM public.order_status_history AS h WHERE h.order_id = o.id
);
