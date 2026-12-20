// Rules for reading a product spreadsheet: which columns mean what, and whether one row is acceptable.
// Pure functions (no database), so they are tested directly in excelRules.test.js.

// key = the product field, label = the template heading, aliases = other headings that are recognised automatically.
export const FIELDS = [
  { key: 'name', label: 'Product Name', aliases: ['name', 'product', 'title', 'item', 'item name', 'product description'] },
  { key: 'barcode', label: 'Barcode', aliases: ['ean', 'upc', 'gtin', 'qr', 'barcode qr', 'code', 'barcode ean'] },
  { key: 'sku', label: 'SKU / Product ID', aliases: ['sku', 'product id', 'productid', 'id', 'item code', 'ref'] },
  { key: 'category', label: 'Category', aliases: ['category path', 'main category', 'department', 'group'] },
  { key: 'subcategory', label: 'Subcategory', aliases: ['sub category', 'sub-category', 'subcat'] },
  { key: 'price', label: 'Selling Price', aliases: ['price', 'sell price', 'retail', 'retail price', 'rrp', 'sale price'] },
  { key: 'wasPrice', label: 'Was Price', aliases: ['old price', 'was', 'compare at price', 'original price'] },
  { key: 'costPrice', label: 'Cost Price', aliases: ['cost', 'buy price', 'bought for', 'buying price', 'purchase price'] },
  { key: 'stock', label: 'Stock Quantity', aliases: ['stock', 'stock qty', 'qty', 'quantity', 'units', 'on hand'] },
  { key: 'branch', label: 'Branch', aliases: ['shop', 'store', 'location'] },
  { key: 'brand', label: 'Brand', aliases: ['make', 'manufacturer'] },
  { key: 'condition', label: 'Condition', aliases: ['grade'] },
  { key: 'description', label: 'Description', aliases: ['details', 'notes', 'desc', 'product details'] },
  { key: 'image', label: 'Product Image URL', aliases: ['image', 'image url', 'photo', 'picture', 'img'] },
  { key: 'status', label: 'Status', aliases: ['active', 'visible', 'live'] },
  { key: 'action', label: 'Action', aliases: ['delete', 'operation', 'row action'] },
]
export const ACTIONS = ['add', 'update', 'delete']
export const CONDITIONS = ['New', 'Used', 'Refurbished']
export const MAX_ROWS = 100_000

const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// headers -> { fieldKey: columnIndex }. The heading's own label wins over an alias; a column is used for one field only.
export function autoMap(headers) {
  const mapping = {}
  const used = new Set()
  const heads = headers.map(squash)
  for (const pass of ['label', 'key', 'alias']) {
    for (const f of FIELDS) {
      if (f.key in mapping) continue
      const want = pass === 'label' ? [squash(f.label)] : pass === 'key' ? [squash(f.key)] : f.aliases.map(squash)
      const i = heads.findIndex((h, n) => !used.has(n) && want.includes(h))
      if (i >= 0) { mapping[f.key] = i; used.add(i) }
    }
  }
  return mapping
}

// A cell as plain text: numbers lose Excel's float noise, rich text and formulas give their shown text, dates become ISO days.
export function cellText(v) {
  if (v == null) return ''
  if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v)
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('').trim()
    if ('result' in v) return cellText(v.result)
    if ('text' in v) return cellText(v.text)
    return ''
  }
  return String(v).trim()
}

const money = (s, label, errors) => {
  if (s === '') return undefined
  const n = Number(s.replace(/[£,\s]/g, ''))
  if (!Number.isFinite(n) || n < 0 || n > 9_999_999) { errors.push(`${label} must be a number like 9.99, but the file has "${s.slice(0, 40)}"`); return undefined }
  return Math.round(n * 100) / 100
}
const yes = (s) => /^(1|yes|y|true|active|live|on|visible)$/i.test(s)
const no = (s) => /^(0|no|n|false|inactive|hidden|off)$/i.test(s)

// Category and Subcategory cells -> ['Laptops', 'MacBook', 'MacBook Air'] ("A > B" or "A › B" both work).
export const pathOf = (category, subcategory) =>
  [category, subcategory].filter(Boolean).join(' > ').split(/\s*[>›»]\s*/).map((p) => p.trim()).filter(Boolean)

// One spreadsheet row -> { rec, errors }. Blank cells mean "leave as it is" on an update, so absent fields are simply not set.
export function readRow(cells, mapping) {
  const errors = []
  const get = (k) => (k in mapping ? cellText(cells[mapping[k]]) : '')
  const rec = {}
  const text = (k, max, label) => {
    const s = get(k)
    if (s.length > max) errors.push(`${label} is longer than ${max} characters`)
    else if (s) rec[k] = s
  }
  text('name', 200, 'Product name'); text('brand', 100, 'Brand'); text('description', 5000, 'Description'); text('image', 1000, 'Image URL')
  text('barcode', 64, 'Barcode'); text('sku', 64, 'SKU'); text('branch', 100, 'Branch')
  if (rec.image && !/^(https?:\/\/|\/)/i.test(rec.image)) errors.push('Image must be a web address (http...) or a path on this site')
  for (const [k, label] of [['price', 'Selling price'], ['wasPrice', 'Was price'], ['costPrice', 'Cost price']]) {
    const n = money(get(k), label, errors)
    if (n !== undefined) rec[k] = n
  }
  const stock = get('stock')
  if (stock !== '') {
    const n = Number(stock.replace(/,/g, ''))
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) errors.push(`Stock must be a whole number like 5, but the file has "${stock.slice(0, 40)}"`)
    else rec.stock = n
  }
  const cond = get('condition')
  if (cond) {
    const hit = CONDITIONS.find((c) => c.toLowerCase() === cond.toLowerCase())
    if (hit) rec.condition = hit; else errors.push(`Condition "${cond}" must be New, Used or Refurbished`)
  }
  const status = get('status')
  if (status) {
    if (yes(status)) rec.active = true
    else if (no(status)) rec.active = false
    else errors.push(`Status "${status}" must be Active or Hidden`)
  }
  const action = get('action').toLowerCase()
  if (action) {
    const a = /^(remove|del|x)$/.test(action) ? 'delete' : action === 'new' || action === 'create' ? 'add' : action
    if (ACTIONS.includes(a)) rec.action = a; else errors.push(`Action "${action}" must be add, update or delete`)
  }
  const path = pathOf(get('category'), get('subcategory'))
  if (path.some((p) => p.length > 100)) errors.push('A category name is longer than 100 characters')
  else if (path.length > 12) errors.push('Categories can go at most 12 levels deep')
  else if (path.length) rec.path = path
  if (!Object.keys(rec).length) return { rec: null, errors: [] } // an empty line
  return { rec, errors }
}

// A new product needs these; an update only changes what the row provides.
export function missingForNew(rec) {
  const miss = []
  if (!rec.name) miss.push('Product name')
  if (!rec.path) miss.push('Category')
  if (rec.price === undefined) miss.push('Selling price')
  if (rec.costPrice === undefined) miss.push('Cost price')
  return miss
}

// Fields an update can change, as the database columns.
export const COLUMN = { name: 'name', brand: 'brand', price: 'price', wasPrice: 'was_price', costPrice: 'cost_price', condition: 'condition', image: 'image', description: 'description', active: 'active', barcode: 'barcode', sku: 'sku' }

// The rows the "bulk generator" downloads: the same name, category and (optional) prices, one row per item, barcodes blank
// (or counted up from a start number) for staff to fill in.
export function generatedRows({ name, category, count, price, costPrice, brand, startBarcode }) {
  const out = []
  const start = /^\d+$/.test(startBarcode || '') ? BigInt(startBarcode) : null
  for (let i = 0; i < count; i++) {
    out.push([name, start === null ? '' : String(start + BigInt(i)).padStart(String(startBarcode).length, '0'), '', category, '', price ?? '', costPrice ?? '', '', brand || ''])
  }
  return out
}
