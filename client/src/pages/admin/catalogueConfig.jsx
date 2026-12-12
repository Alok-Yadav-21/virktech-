import { gbp } from '../../format'

const active = { key: 'active', label: 'Active', render: (r) => <span className={`badge ${r.active ? 'bg-success' : 'bg-secondary'}`}>{r.active ? 'Yes' : 'No'}</span> }
const activeField = { name: 'active', label: 'Active', type: 'checkbox' }

// Export names double as the /admin/<name> route paths.
export const products = {
  title: 'Products', noun: 'Product', url: '/products',
  defaults: { condition: 'New', active: true },
  columns: [
    { key: 'image', label: '', render: (r) => r.image && <img src={r.image} alt="" width="48" height="36" className="object-fit-cover rounded" /> },
    { key: 'name', label: 'Name' },
    { key: 'barcode', label: 'Barcode', render: (r) => r.barcode && <span className="font-monospace">{r.barcode}</span> },
    { key: 'category', label: 'Category' },
    { key: 'condition', label: 'Condition' },
    { key: 'price', label: 'Price', render: (r) => gbp(r.price) },
    { key: 'costPrice', label: 'Bought for', render: (r) => (r.costPrice == null ? <span className="badge bg-danger">Missing</span> : gbp(r.costPrice)) },
    { key: 'stockTotal', label: 'Stock (all branches)' },
    active,
  ],
  fields: [
    { name: 'name', label: 'Name', required: true, suggest: { url: '/products', fill: ['brand', 'categoryId', 'price', 'wasPrice', 'costPrice', 'condition', 'image', 'description'] },
      hint: 'Start typing: pick a product that already exists to copy its details, then change what differs.' },
    { name: 'brand', label: 'Brand' },
    { name: 'categoryId', label: 'Category', type: 'category', optionsFrom: '/categories', optionLabel: 'label', required: true },
    { name: 'price', label: 'Price (£)', type: 'number', required: true },
    { name: 'wasPrice', label: 'Was price (£, optional)', type: 'number' },
    { name: 'costPrice', label: 'Bought for (£, per item)', type: 'number', required: true, hint: 'Needed so profit is counted. A recorded delivery takes over once there is one for this product.' },
    { name: 'barcode', label: 'Barcode / QR text (optional)', hint: 'The text under the barcode or inside the QR code. Optional: staff can also link it at the till by scanning.' },
    { name: 'condition', label: 'Condition', type: 'choice', choices: ['New', 'Used', 'Refurbished'] },
    { name: 'image', label: 'Image path or URL' },
    { name: 'description', label: 'Description', type: 'textarea' },
    activeField,
  ],
}

export const services = {
  title: 'Services', noun: 'Service', url: '/services', searchable: true, searchHint: 'Search services by model or repair', defaults: { basePrice: 0, active: true },
  columns: [
    { key: 'title', label: 'Title' },
    { key: 'description', label: 'Description' },
    { key: 'basePrice', label: 'From', render: (r) => (r.basePrice ? gbp(r.basePrice) : '-') },
    active,
  ],
  fields: [
    { name: 'title', label: 'Title', required: true },
    { name: 'description', label: 'Description', type: 'textarea' },
    { name: 'basePrice', label: 'From price (£, 0 = not shown)', type: 'number' },
    activeField,
  ],
}

export const branches = {
  title: 'Branches', noun: 'Branch', url: '/branches', defaults: { active: true },
  columns: [
    { key: 'area', label: 'Area' },
    { key: 'name', label: 'Name' },
    { key: 'address', label: 'Address' },
    { key: 'postcode', label: 'Postcode' },
    { key: 'phone', label: 'Phone' },
    { key: 'ip', label: 'Shop IP', render: (r) => r.ip || 'Not set' },
    active,
  ],
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'area', label: 'Area', required: true },
    { name: 'address', label: 'Address' },
    { name: 'postcode', label: 'Postcode' },
    { name: 'phone', label: 'Phone' },
    { name: 'ip', label: 'Shop internet IP', type: 'ip', hint: 'Staff signing in from this IP are placed at this branch. Open this form on a computer in the shop and press the button. Needs a fixed IP from the internet provider.' },
    activeField,
  ],
}
