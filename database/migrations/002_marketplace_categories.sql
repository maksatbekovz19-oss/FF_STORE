INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES
  ('Membership', 'membership', 'Weekly Membership, Monthly Membership, Booyah Pass and EVO Pass.', 2, TRUE),
  ('Accounts', 'accounts', 'Browse and filter available gaming accounts.', 3, TRUE),
  ('Special Offers', 'special-offers', 'Promotions and limited-time deals.', 4, TRUE),
  ('Gift Cards', 'gift-cards', 'Gift card marketplace.', 5, TRUE),
  ('VIP Club', 'vip-club', 'VIP rewards and membership benefits.', 6, TRUE),
  ('Tournaments', 'tournaments', 'Competitive gaming events.', 7, TRUE),
  ('FF Market', 'ff-market', 'Community marketplace for FF STORE KG.', 8, TRUE)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

UPDATE categories SET sort_order = 1 WHERE slug = 'free-fire-diamonds';
