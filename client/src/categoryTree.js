// Helpers over the flat /categories list ({ id, name, parentId, label, productCount }).
export function treeOf(list = []) {
  const byId = new Map(list.map((c) => [c.id, c]))
  const kids = new Map()
  for (const c of list) {
    const key = c.parentId ?? null
    if (!kids.has(key)) kids.set(key, [])
    kids.get(key).push(c)
  }
  const totals = new Map() // products in a category and everything inside it
  const total = (c) => {
    if (!totals.has(c.id)) totals.set(c.id, c.productCount + (kids.get(c.id) || []).reduce((n, k) => n + total(k), 0))
    return totals.get(c.id)
  }
  list.forEach(total)
  return {
    byId,
    children: (id) => kids.get(id ?? null) || [],
    total: (id) => totals.get(id) || 0,
    // is `id` the category `root` or somewhere inside it?
    within: (id, root) => { for (let c = byId.get(id); c; c = byId.get(c.parentId)) if (c.id === root) return true; return false },
  }
}
