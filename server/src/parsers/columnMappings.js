/**
 * Column mappings per report type.
 *
 * KDP and Amazon Ads exports do NOT share column names — and even the same
 * report type varies by marketplace, language and export date
 * (e.g. "Royalty" vs "Royalty (USD)" vs "Estimated Royalty"). Every mapping
 * below lists ALL known header variants for a canonical field. Matching is
 * done against the NORMALIZED header (see csvParser.normalizeHeader), so
 * case, spacing and punctuation differences are already handled.
 *
 * Canonical field naming: camelCase, one name per concept across reports
 * where the concept is the same (e.g. `date`, `marketplace`, `asin`).
 *
 * To add a new variant: append the normalized header string to the right
 * field's `variants` list. To add a new report type: add an entry to
 * REPORT_MAPPINGS with `fields`, `required` and `detect` hints.
 */

import { normalizeHeader } from './csvParser.js';

/**
 * Report-type definitions.
 * fields: { canonicalField: { variants: string[] (normalized), type, description } }
 * required: canonical fields that must be present (as a column) for the file
 *   to be accepted as this report type.
 * detect: normalized headers whose presence strongly suggests this type.
 */
export const REPORT_MAPPINGS = {
  'kdp-sales': {
    label: 'KDP Sales / Royalty report (KDP dashboard export)',
    fields: {
      date: { variants: ['date', 'order_date', 'sale_date', 'transaction_date'], type: 'date', description: 'Date of the sale' },
      title: { variants: ['title', 'book_title', 'product_title'], type: 'string', description: 'Book title as shown in KDP' },
      asin: { variants: ['asin', 'asin_isbn', 'isbn', 'asin_isbn_13'], type: 'string', description: 'ASIN (or ISBN when ASIN absent)' },
      author: { variants: ['author', 'author_name'], type: 'string', description: 'Author name' },
      marketplace: { variants: ['marketplace', 'market_place', 'country', 'store', 'amazon_store'], type: 'string', description: 'e.g. Amazon.com, Amazon.co.uk' },
      unitsSold: { variants: ['units_sold', 'units', 'quantity', 'net_units_sold', 'orders', 'units_ordered'], type: 'number', description: 'Net units sold' },
      royalty: { variants: ['royalty', 'royalty_usd', 'estimated_royalty', 'royalty_amount', 'royalties', 'net_royalty'], type: 'money', description: 'Royalty earned (report currency)' },
      grossRevenue: { variants: ['gross_revenue', 'revenue', 'total_revenue', 'gross_sales', 'net_revenue', 'sales_revenue'], type: 'money', description: 'Gross revenue for the row (report currency). Used as-is when present; otherwise list price x units.' },
      currency: { variants: ['currency', 'royalty_currency', 'curr'], type: 'string', description: 'Currency code of the royalty column' },
      listPrice: { variants: ['list_price', 'price', 'sale_price', 'unit_price'], type: 'money', description: 'List price per unit' },
      royaltyRate: { variants: ['royalty_rate', 'rate'], type: 'number', description: 'Royalty rate (35 or 70)' },
      format: { variants: ['format', 'book_format', 'type', 'product_type'], type: 'string', description: 'eBook / Paperback / Hardcover' },
      kenpRead: { variants: ['kenp_read', 'kenp', 'pages_read', 'kindle_edition_normalized_pages_read'], type: 'number', description: 'KENP pages read (KDP Select)' },
    },
    required: ['date'],
    detect: ['royalty', 'units_sold', 'kenp_read'],
  },

  'kdp-royalty': {
    label: 'KDP Royalty report (monthly royalty / payment report)',
    fields: {
      date: { variants: ['date', 'period', 'month', 'royalty_period', 'payment_date'], type: 'date', description: 'Royalty period or payment date' },
      title: { variants: ['title', 'book_title'], type: 'string', description: 'Book title' },
      asin: { variants: ['asin', 'isbn', 'asin_isbn'], type: 'string', description: 'ASIN / ISBN' },
      marketplace: { variants: ['marketplace', 'country', 'store'], type: 'string', description: 'Marketplace' },
      unitsSold: { variants: ['units_sold', 'units', 'quantity', 'net_units_sold'], type: 'number', description: 'Units sold in period' },
      royalty: { variants: ['royalty', 'royalty_usd', 'estimated_royalty', 'amount', 'total_royalty', 'royalty_amount'], type: 'money', description: 'Royalty amount' },
      currency: { variants: ['currency', 'curr'], type: 'string', description: 'Currency code' },
      kenpRead: { variants: ['kenp_read', 'kenp', 'pages_read'], type: 'number', description: 'KENP pages read' },
      kenpRoyalty: { variants: ['kenp_royalty', 'kenp_earnings', 'kindle_unlimited_royalty'], type: 'money', description: 'Royalty from KENP reads' },
    },
    required: ['date', 'royalty'],
    detect: ['total_royalty', 'kenp_royalty'],
  },

  'kdp-kenp': {
    label: 'KDP KENP / Kindle Unlimited pages-read report',
    fields: {
      date: { variants: ['date', 'read_date'], type: 'date', description: 'Date of the reads' },
      title: { variants: ['title', 'book_title'], type: 'string', description: 'Book title' },
      asin: { variants: ['asin', 'isbn'], type: 'string', description: 'ASIN / ISBN' },
      marketplace: { variants: ['marketplace', 'country', 'store'], type: 'string', description: 'Marketplace' },
      kenpRead: { variants: ['kenp_read', 'kenp', 'pages_read', 'kindle_edition_normalized_pages_read', 'pages'], type: 'number', description: 'KENP pages read' },
      borrows: { variants: ['borrows', 'borrowed_units', 'loans'], type: 'number', description: 'Number of borrows' },
    },
    required: ['date', 'kenpRead'],
    detect: ['kindle_edition_normalized_pages_read', 'pages_read'],
  },

  // Amazon Ads console campaign export (Campaign_YYYY_MM_DD.csv) uses
  // campaign_start_date / total_cost / campaign_country / state — mapped
  // below after a real user file was rejected as a royalty report and
  // would otherwise have imported with no date and zero spend.
  'ads-campaign': {
    label: 'Amazon Ads campaign report',
    fields: {
      date: { variants: ['date', 'start_date', 'report_date', 'campaign_start_date'], type: 'date', description: 'Report date' },
      campaignId: { variants: ['campaign_id', 'campaignid'], type: 'string', description: 'Campaign ID' },
      campaignName: { variants: ['campaign_name', 'campaign', 'campaignname'], type: 'string', description: 'Campaign name' },
      campaignStatus: { variants: ['campaign_status', 'status', 'state'], type: 'string', description: 'enabled / paused / archived' },
      adGroupId: { variants: ['ad_group_id', 'adgroup_id'], type: 'string', description: 'Ad group ID' },
      adGroupName: { variants: ['ad_group_name', 'ad_group', 'adgroup_name'], type: 'string', description: 'Ad group name' },
      impressions: { variants: ['impressions'], type: 'number', description: 'Impressions' },
      clicks: { variants: ['clicks'], type: 'number', description: 'Clicks' },
      spend: { variants: ['spend', 'cost', 'spend_usd', 'total_spend', 'total_cost'], type: 'money', description: 'Ad spend' },
      sales: { variants: ['sales', 'attributed_sales', 'sales_7d', 'sales_14d', 'attributed_sales_7d', 'attributed_sales_14d'], type: 'money', description: 'Attributed sales' },
      orders: { variants: ['orders', 'attributed_orders', 'orders_7d', 'purchases', 'attributed_purchases_7d', 'attributed_purchases_14d'], type: 'number', description: 'Attributed orders' },
      acos: { variants: ['acos', 'acos_7d', 'acos_14d'], type: 'number', description: 'ACOS % (spend / sales)' },
      ctr: { variants: ['ctr', 'click_through_rate'], type: 'number', description: 'Click-through rate %' },
      cpc: { variants: ['cpc', 'cost_per_click', 'avg_cpc'], type: 'money', description: 'Average cost per click' },
      marketplace: { variants: ['marketplace', 'market_place', 'country', 'store', 'campaign_country'], type: 'string', description: 'Marketplace the ad ran on' },
      currency: { variants: ['currency', 'curr'], type: 'string', description: 'Currency code' },
    },
    required: ['campaignName'],
    detect: ['campaign_name', 'campaign_id', 'acos'],
  },

  'ads-keyword': {
    label: 'Amazon Ads keyword / targeting report',
    fields: {
      date: { variants: ['date', 'report_date'], type: 'date', description: 'Report date' },
      campaignName: { variants: ['campaign_name', 'campaign'], type: 'string', description: 'Campaign name' },
      campaignId: { variants: ['campaign_id'], type: 'string', description: 'Campaign ID' },
      adGroupName: { variants: ['ad_group_name', 'ad_group'], type: 'string', description: 'Ad group name' },
      keyword: { variants: ['keyword', 'keyword_text', 'targeting', 'target', 'search_term'], type: 'string', description: 'Keyword or targeting expression' },
      keywordId: { variants: ['keyword_id', 'keywordid'], type: 'string', description: 'Keyword ID' },
      matchType: { variants: ['match_type', 'matchtype'], type: 'string', description: 'broad / phrase / exact' },
      bid: { variants: ['bid', 'keyword_bid'], type: 'money', description: 'Keyword bid' },
      impressions: { variants: ['impressions'], type: 'number', description: 'Impressions' },
      clicks: { variants: ['clicks'], type: 'number', description: 'Clicks' },
      spend: { variants: ['spend', 'cost'], type: 'money', description: 'Ad spend' },
      sales: { variants: ['sales', 'attributed_sales', 'attributed_sales_7d', 'attributed_sales_14d'], type: 'money', description: 'Attributed sales' },
      orders: { variants: ['orders', 'attributed_orders', 'attributed_purchases_7d', 'attributed_purchases_14d'], type: 'number', description: 'Attributed orders' },
      acos: { variants: ['acos'], type: 'number', description: 'ACOS %' },
      marketplace: { variants: ['marketplace', 'market_place', 'country', 'store'], type: 'string', description: 'Marketplace the ad ran on' },
      currency: { variants: ['currency', 'curr'], type: 'string', description: 'Currency code' },
    },
    required: ['keyword'],
    detect: ['keyword_text', 'match_type', 'keyword_id'],
  },

  'ads-search-term': {
    label: 'Amazon Ads search-term report (customer search terms)',
    fields: {
      date: { variants: ['date', 'report_date'], type: 'date', description: 'Report date' },
      campaignName: { variants: ['campaign_name', 'campaign'], type: 'string', description: 'Campaign name' },
      adGroupName: { variants: ['ad_group_name', 'ad_group'], type: 'string', description: 'Ad group name' },
      searchTerm: { variants: ['search_term', 'customer_search_term', 'searchterm'], type: 'string', description: 'Customer search term' },
      keyword: { variants: ['keyword', 'keyword_text', 'targeting'], type: 'string', description: 'Keyword that triggered the term' },
      matchType: { variants: ['match_type', 'matchtype'], type: 'string', description: 'broad / phrase / exact' },
      impressions: { variants: ['impressions'], type: 'number', description: 'Impressions' },
      clicks: { variants: ['clicks'], type: 'number', description: 'Clicks' },
      spend: { variants: ['spend', 'cost'], type: 'money', description: 'Ad spend' },
      sales: { variants: ['sales', 'attributed_sales', 'attributed_sales_7d', 'attributed_sales_14d'], type: 'money', description: 'Attributed sales' },
      orders: { variants: ['orders', 'attributed_orders', 'attributed_purchases_7d', 'attributed_purchases_14d'], type: 'number', description: 'Attributed orders' },
      acos: { variants: ['acos'], type: 'number', description: 'ACOS %' },
      marketplace: { variants: ['marketplace', 'market_place', 'country', 'store'], type: 'string', description: 'Marketplace the ad ran on' },
      currency: { variants: ['currency', 'curr'], type: 'string', description: 'Currency code' },
    },
    required: ['searchTerm'],
    detect: ['customer_search_term', 'search_term'],
  },

  'trends': {
    label: 'Google Trends CSV export (manual export, see integrations/googleTrendsAdapter)',
    fields: {
      date: { variants: ['date', 'week', 'month'], type: 'date', description: 'Week / date of the data point' },
      term: { variants: ['term', 'keyword', 'search_term', 'query'], type: 'string', description: 'Trend term' },
      interest: { variants: ['interest', 'interest_over_time', 'value', 'score'], type: 'number', description: 'Relative interest 0-100' },
      region: { variants: ['region', 'country', 'geo'], type: 'string', description: 'Region (if a regional export)' },
    },
    required: ['date'],
    detect: ['interest_over_time'],
  },

  'expenses': {
    label: 'Expense CSV (manual expense log — creates Expense records)',
    fields: {
      date: { variants: ['date', 'expense_date', 'transaction_date'], type: 'date', description: 'Date of the expense' },
      category: { variants: ['category', 'expense_category', 'type'], type: 'string', description: 'Must match the Expense enum: ads, cover, editing, formatting, tools, tax, other' },
      description: { variants: ['description', 'details', 'note', 'memo', 'item'], type: 'string', description: 'What the expense was for' },
      amount: { variants: ['amount', 'cost', 'total', 'price', 'expense_amount'], type: 'money', description: 'Amount spent' },
      currency: { variants: ['currency', 'curr'], type: 'string', description: 'Currency code of the amount' },
      marketplace: { variants: ['marketplace', 'market_place', 'country', 'store'], type: 'string', description: 'Marketplace the expense relates to (optional)' },
      book: { variants: ['book', 'book_title', 'title'], type: 'string', description: 'Book title the expense relates to (optional)' },
      asin: { variants: ['asin', 'asin_isbn', 'isbn'], type: 'string', description: 'ASIN of the book the expense relates to (optional)' },
    },
    required: ['date', 'category', 'amount'],
    detect: ['expense_category', 'expense_amount'],
  },
};

export const REPORT_TYPES = Object.keys(REPORT_MAPPINGS);

/**
 * Detect the most likely report type from a list of normalized headers.
 * Returns { reportType, score, matched } or { reportType: null } when
 * nothing matches confidently. The caller should ask the user to confirm
 * or pick a type when the score is low — never silently guess.
 */
export function detectReportType(normalizedHeaders) {
  const headers = new Set(normalizedHeaders.map((h) => normalizeHeader(h)));
  let best = { reportType: null, score: 0, matched: [] };
  for (const [reportType, def] of Object.entries(REPORT_MAPPINGS)) {
    const matched = def.detect.filter((d) => headers.has(d));
    // Also count how many of the type's fields are present at all.
    let fieldHits = 0;
    for (const fieldDef of Object.values(def.fields)) {
      if (fieldDef.variants.some((v) => headers.has(v))) fieldHits += 1;
    }
    const score = matched.length * 3 + fieldHits;
    if (score > best.score) best = { reportType, score, matched, fieldHits };
  }
  // Require at least one strong `detect` hit, otherwise it is a guess.
  if (best.matched.length === 0) return { reportType: null, score: best.score, matched: [], fieldHits: best.fieldHits ?? 0 };
  return best;
}

/**
 * Build a column map for a report type from actual (normalized) headers:
 * { canonicalField: actualNormalizedHeader } for every field found.
 * Also returns `unmapped` headers the mapping did not recognize.
 */
export function buildColumnMap(reportType, normalizedHeaders) {
  const def = REPORT_MAPPINGS[reportType];
  if (!def) throw new Error(`Unknown report type: ${reportType}. Known types: ${REPORT_TYPES.join(', ')}`);
  const headers = new Set(normalizedHeaders.map((h) => normalizeHeader(h)));
  const map = {};
  const usedHeaders = new Set();
  for (const [field, fieldDef] of Object.entries(def.fields)) {
    const hit = fieldDef.variants.find((v) => headers.has(v));
    if (hit) {
      map[field] = hit;
      usedHeaders.add(hit);
    }
  }
  const missingRequired = def.required.filter((f) => !(f in map));
  const unmapped = [...headers].filter((h) => !usedHeaders.has(h) && h !== '');
  return { reportType, map, missingRequired, unmapped, label: def.label };
}

/** Map one raw row (keyed by normalized header) to canonical fields. */
export function mapRow(columnMap, rawRow) {
  const out = {};
  for (const [field, header] of Object.entries(columnMap.map)) {
    out[field] = rawRow[header] ?? '';
  }
  out.__rowNumber = rawRow.__rowNumber;
  out.__raw = rawRow; // keep the raw row for traceability / reprocessing
  return out;
}

/** Field type for a canonical field in a report type (or 'string'). */
export function fieldType(reportType, field) {
  return REPORT_MAPPINGS[reportType]?.fields[field]?.type ?? 'string';
}

export default { REPORT_MAPPINGS, REPORT_TYPES, detectReportType, buildColumnMap, mapRow, fieldType };
