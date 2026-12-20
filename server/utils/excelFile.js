import ExcelJS from 'exceljs'
import { Readable } from 'stream'
import { fail } from './validate.js'
import { FIELDS, MAX_ROWS, cellText } from './excelRules.js'

const MAX_COLS = 60

// Trust the file's contents, not its name: an .xlsx is a zip ("PK"), a .csv is text with no binary bytes.
export function kindOf(name, buf) {
  const ext = /\.([a-z0-9]+)$/i.exec(name || '')?.[1]?.toLowerCase()
  if (ext === 'xls') throw fail(400, 'Old .xls files are not supported. In Excel choose Save As > Excel Workbook (.xlsx) and upload that.')
  if (ext === 'xlsx') {
    if (buf.length < 4 || buf.readUInt32BE(0) !== 0x504b0304) throw fail(400, 'That file is not a real .xlsx workbook')
    return 'xlsx'
  }
  if (ext === 'csv') {
    if (buf.subarray(0, 4096).includes(0)) throw fail(400, 'That file is not a real .csv text file')
    return 'csv'
  }
  throw fail(400, 'Upload an .xlsx or .csv file')
}

// First sheet -> { headers, rows } as plain text cells. The first non-empty row is the heading row.
export async function readSheet(buf, name, sheetName) {
  const kind = kindOf(name, buf)
  const wb = new ExcelJS.Workbook()
  let ws
  try {
    if (kind === 'csv') ws = await wb.csv.read(Readable.from(buf))
    else { await wb.xlsx.load(buf); ws = wb.worksheets.find((s) => s.name === sheetName && s.actualRowCount > 0) || wb.worksheets.find((s) => s.actualRowCount > 0) }
  } catch {
    throw fail(400, 'The file could not be read. Is it damaged or password protected?')
  }
  if (!ws || !ws.actualRowCount) throw fail(400, 'The file has no rows')
  if (ws.actualRowCount > MAX_ROWS + 1) throw fail(400, `The file has more than ${MAX_ROWS.toLocaleString('en-GB')} rows. Split it into smaller files.`)
  const all = []
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells = []
    for (let c = 1; c <= Math.min(row.cellCount, MAX_COLS); c++) cells.push(row.getCell(c).value)
    all.push(cells)
  })
  const headers = (all.shift() || []).map((h) => cellText(h))
  while (headers.length && !headers[headers.length - 1]) headers.pop()
  if (!headers.length) throw fail(400, 'The first row must hold the column headings')
  // The problems list this page downloads has Row / Status / Problem columns. It is easy to upload it by mistake.
  const low = headers.map((h) => h.toLowerCase())
  if (low.includes('problem') && low.includes('row') && low.includes('status')) {
    throw fail(400, 'This is the list of problems you downloaded, not a product list. Upload your own product file instead (use "Download template" for the right layout).')
  }
  const sheets = kind === 'csv' ? [] : wb.worksheets.filter((s) => s.actualRowCount > 1).map((s) => s.name)
  return { headers, sheet: ws.name, sheets, rows: all.map((r) => headers.map((_, i) => r[i] ?? null)) }
}

const style = (ws) => {
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8590C' } }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  ws.columns.forEach((c) => { c.width = Math.min(Math.max(String(c.header).length + 4, 14), 40) })
}

// A sheet of rows as an .xlsx buffer.
export async function sheetBuffer(name, headers, rows) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(name)
  ws.columns = headers.map((h) => ({ header: h }))
  rows.forEach((r) => ws.addRow(r))
  style(ws)
  // Barcodes and SKUs are text, so Excel does not turn 0123 into 123 or 5.0E+12.
  headers.forEach((h, i) => { if (/barcode|sku/i.test(h)) ws.getColumn(i + 1).numFmt = '@' })
  return wb.xlsx.writeBuffer()
}

export const TEMPLATE_HEADERS = FIELDS.map((f) => f.label)

export async function templateBuffer() {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Products')
  ws.columns = TEMPLATE_HEADERS.map((h) => ({ header: h }))
  const row = (o) => FIELDS.map((f) => o[f.key] ?? '')
  ws.addRow(row({ name: 'Example Phone Case', barcode: '5012345000011', sku: 'CASE-001', category: 'Accessories > Phone covers', price: 9.99, costPrice: 3.5, stock: 20, branch: 'Wembley', brand: 'Acme', condition: 'New', description: 'Clear case', status: 'Active' }))
  ws.addRow(row({ name: 'Example Phone Case', barcode: '5012345000028', sku: 'CASE-002', category: 'Accessories > Phone covers', price: 11.99, costPrice: 4, stock: 5, branch: 'Wembley', brand: 'Acme', condition: 'New', status: 'Active' }))
  style(ws)
  ws.getColumn(2).numFmt = '@'; ws.getColumn(3).numFmt = '@'
  const guide = wb.addWorksheet('How to fill this in')
  ;[
    ['Column', 'What to put'],
    ['Product Name / Barcode / SKU', 'Every product needs a Barcode or SKU. The same name with different barcodes makes separate products.'],
    ['Category', 'A path such as Accessories > Phone covers > iPhone. Missing categories are created. Or put the main one here and the rest in Subcategory.'],
    ['Selling Price, Cost Price', 'Required for a new product. On an update, a blank cell leaves the value as it is.'],
    ['Stock Quantity + Branch', 'Sets the stock count at that branch. Both columns must be filled.'],
    ['Status', 'Active or Hidden.'],
    ['Action', 'Leave blank to add or update automatically. Write "delete" to remove a product (the admin password is asked for before anything is deleted).'],
    ['Extra columns', 'Columns the website does not use are ignored. You can map differently named columns when you upload.'],
  ].forEach((r) => guide.addRow(r))
  guide.getRow(1).font = { bold: true }; guide.columns = [{ width: 32 }, { width: 110 }]
  return wb.xlsx.writeBuffer()
}
