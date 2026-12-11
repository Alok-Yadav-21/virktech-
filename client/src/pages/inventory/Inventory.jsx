import { useCallback, useState } from 'react'
import AddFlow from './AddFlow'

// The staff "Add stock" page: scan or tap what you counted and add it to your branch's stock. That is all staff can do here;
// deliveries and fixing a count are admin's (the server refuses them for staff too, so hiding them is not the only guard).
export default function Inventory() {
  const [, setDirty] = useState(false) // a list that is not saved yet
  const onDirty = useCallback(setDirty, [])
  return (
    <>
      <h1 className="h3 mb-3">Add stock</h1>
      <AddFlow onDirty={onDirty} />
    </>
  )
}
