'use strict';

const CATALOG_GROUPS = Object.freeze({
  diamonds: 'Алмаз пакеттері',
  weekly_lite: 'Weekly Lite',
  weekly_membership: 'Weekly Membership',
  monthly_membership: 'Monthly Membership',
  other: 'Башка Free Fire CIS товарлары'
});

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function searchableFields(value) {
  if (!value || typeof value !== 'object') return '';
  return [value.slug, value.name, value.category_slug, value.category_name, value.region,
    value.server, value.product_name, value.sku_code, value.kind, value.unit]
    .map(text).filter(Boolean).join(' ').toLowerCase();
}

function classifyFreeFireSku({ brand, product, sku }) {
  const label = [brand?.name, brand?.slug, product?.name, product?.slug, sku?.name, sku?.sku_code, sku?.kind, sku?.unit]
    .map(text).filter(Boolean).join(' ').toLowerCase();
  if (/weekly[\s_-]*lite|lite[\s_-]*weekly|недельн\S*\s+лайт|еженедельн\S*\s+лайт/.test(label)) return 'weekly_lite';
  if (/monthly[\s_-]*(membership|member|pass)|monthly.*weekly|месячн\S*\s+(подписк|мембер)/.test(label)) return 'monthly_membership';
  if (/weekly[\s_-]*(membership|member|pass)|weekly.*membership|недельн\S*\s+(подписк|мембер)/.test(label)) return 'weekly_membership';
  if (/diamond|алмаз|бриллиант/.test(label)) return 'diamonds';
  return 'other';
}

function safeRequiredFields(fields) {
  if (!Array.isArray(fields)) return [];
  return fields.map((field) => ({
    key: text(field?.key) || null,
    label: text(field?.label) || null,
    type: text(field?.type) || null,
    required: typeof field?.required === 'boolean' ? field.required : null,
    pattern: text(field?.pattern) || null,
    placeholder: text(field?.placeholder) || null
  }));
}

function collectFreeFireCisSkus(catalog) {
  const brands = Array.isArray(catalog?.brands) ? catalog.brands : [];
  const items = [];
  for (const brand of brands) {
    const products = Array.isArray(brand?.products) ? brand.products : [];
    for (const product of products) {
      const skus = Array.isArray(product?.skus) ? product.skus : [];
      for (const sku of skus) {
        const fields = Array.isArray(sku?.required_fields) ? sku.required_fields : product?.required_fields;
        const regionText = [searchableFields(brand), searchableFields(product), searchableFields(sku),
          ...(Array.isArray(fields) ? fields.map((field) => `${text(field?.key)} ${text(field?.label)} ${text(field?.placeholder)}`) : [])]
          .join(' ');
        if (!/free\s*fire|free-fire|freefire/i.test(regionText) || !/\bcis\b|commonwealth of independent states/i.test(regionText)) continue;
        items.push({
          brand_slug: text(brand?.slug) || null,
          brand_name: text(brand?.name) || null,
          product_name: text(product?.name) || null,
          sku_id: text(sku?.sku_id) || null,
          sku_code: text(sku?.sku_code) || null,
          name: text(sku?.name) || text(product?.name) || null,
          price_usd: sku?.price_usd ?? null,
          retail_price_usd: sku?.retail_price_usd ?? null,
          currency: 'USD',
          kind: text(sku?.kind) || null,
          required_fields: safeRequiredFields(fields),
          group: classifyFreeFireSku({ brand, product, sku })
        });
      }
    }
  }
  return items;
}

function diamondAmountFromName(name) {
  const match = text(name).match(/(?:^|\D)(\d{1,7})\s*(?:diamond|diamonds|алмаз\S*|бриллиант\S*)/i)
    || text(name).match(/(?:diamond|diamonds|алмаз\S*|бриллиант\S*)\s*(\d{1,7})/i);
  return match ? Number(match[1]) : null;
}

function localProductGroup(product) {
  const slug = text(product.category_slug).toLowerCase();
  if (slug === 'free-fire-diamonds') return 'diamonds';
  if (slug === 'membership') return classifyFreeFireSku({ product: { name: product.name } });
  return 'other';
}

function buildYupayCatalogReport(catalog, localProducts = []) {
  const items = collectFreeFireCisSkus(catalog);
  const groups = Object.fromEntries(Object.keys(CATALOG_GROUPS).map((key) => [key, items.filter((item) => item.group === key)]));
  const comparison = (Array.isArray(localProducts) ? localProducts : []).map((local) => {
    const group = localProductGroup(local);
    const amount = Number.isInteger(Number(local.diamond_amount)) && local.diamond_amount !== null ? Number(local.diamond_amount) : diamondAmountFromName(local.name);
    const candidates = items.filter((sku) => {
      if (group === 'diamonds') return sku.group === 'diamonds' && amount !== null && diamondAmountFromName(`${sku.name || ''} ${sku.product_name || ''}`) === amount;
      return group !== 'other' && sku.group === group;
    }).map((sku) => ({
      sku_id: sku.sku_id,
      sku_code: sku.sku_code,
      name: sku.name,
      price_usd: sku.price_usd,
      retail_price_usd: sku.retail_price_usd,
      currency: sku.currency,
      kind: sku.kind,
      required_fields: sku.required_fields,
      reason: group === 'diamonds' ? `Алмаз саны дал келет: ${amount}` : `Товар түрү дал келет: ${CATALOG_GROUPS[group]}`,
      admin_confirmation_required: true
    }));
    return {
      local_product_id: local.id,
      local_name: local.name,
      local_category: local.category_slug,
      local_price_kgs: local.price,
      diamond_amount: amount,
      group,
      candidates,
      status: candidates.length ? 'needs_admin_confirmation' : 'no_exact_candidate'
    };
  });
  return {
    scope: 'Free Fire CIS',
    fetched_at: new Date().toISOString(),
    supplier_currency: 'USD',
    groups,
    comparison,
    mapping_written: false
  };
}

module.exports = { CATALOG_GROUPS, classifyFreeFireSku, collectFreeFireCisSkus, buildYupayCatalogReport, diamondAmountFromName };
