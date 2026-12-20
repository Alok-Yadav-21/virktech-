import { test, expect } from 'vitest'
import { autoMap, readRow, pathOf, missingForNew, generatedRows, cellText } from './utils/excelRules.js'

test('headings are matched by label, name or alias, one column per field', () => {
  const m = autoMap(['Product Name', 'EAN', 'Product ID', 'Category', 'Sub Category', 'Retail Price', 'Bought For', 'Qty', 'Mystery'])
  expect(m).toMatchObject({ name: 0, barcode: 1, sku: 2, category: 3, subcategory: 4, price: 5, costPrice: 6, stock: 7 })
  expect(Object.values(m)).not.toContain(8)
})

test('categories split on > or › and join with the subcategory', () => {
  expect(pathOf('Accessories > Phone covers', 'iPhone')).toEqual(['Accessories', 'Phone covers', 'iPhone'])
  expect(pathOf('Laptops › MacBook', '')).toEqual(['Laptops', 'MacBook'])
})

test('a row is read as typed values and bad cells are named', () => {
  const map = { name: 0, barcode: 1, price: 2, stock: 3, status: 4 }
  const ok = readRow(['Coca Cola', 100001, '£1,200.50', '5', 'Hidden'], map)
  expect(ok.errors).toEqual([])
  expect(ok.rec).toMatchObject({ name: 'Coca Cola', barcode: '100001', price: 1200.5, stock: 5, active: false })
  const bad = readRow(['x', '1', '-3', '1.5', 'maybe'], map)
  expect(bad.errors.length).toBe(3)
  expect(readRow(['', '', '', '', ''], map).rec, 'empty line').toBeNull()
})

test('a new product needs name, category and both prices', () => {
  expect(missingForNew({ name: 'a', path: ['x'], price: 1, costPrice: 0 })).toEqual([])
  expect(missingForNew({ name: 'a' })).toEqual(['Category', 'Selling price', 'Cost price'])
})

test('the bulk generator repeats the name and counts barcodes up, keeping leading zeros', () => {
  const rows = generatedRows({ name: 'Coca Cola', category: 'Drinks', count: 3, startBarcode: '00099' })
  expect(rows.map((r) => r[0])).toEqual(['Coca Cola', 'Coca Cola', 'Coca Cola'])
  expect(rows.map((r) => r[1])).toEqual(['00099', '00100', '00101'])
  expect(generatedRows({ name: 'a', category: 'b', count: 2 }).map((r) => r[1])).toEqual(['', ''])
})

test('cell values from Excel come out as plain text', () => {
  expect(cellText({ richText: [{ text: 'a' }, { text: 'b' }] })).toBe('ab')
  expect(cellText({ formula: 'A1', result: 7 })).toBe('7')
  expect(cellText(5012345000011)).toBe('5012345000011')
})
