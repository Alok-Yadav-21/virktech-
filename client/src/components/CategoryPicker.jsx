import { useState } from 'react'

// Choose one category out of thousands: type part of its name or path and pick from the matches.
// options: [{ value, label }] where label is the full path.
export default function CategoryPicker({ id, value, required, options = [], onChange }) {
  const [text, setText] = useState(null) // null = not typing, so the chosen category is shown
  const chosen = options.find((o) => o.value === value)
  const words = (text || '').toLowerCase().split(/\s+/).filter(Boolean)
  const matches = text === null ? [] : options.filter((o) => words.every((w) => o.label.toLowerCase().includes(w))).slice(0, 50)

  return (
    <div className="position-relative">
      <input id={id} type="text" autoComplete="off" className="form-control" placeholder="Type to search, e.g. iphone case"
        required={required && !chosen} value={text ?? chosen?.label ?? ''}
        onChange={(e) => { setText(e.target.value); if (chosen) onChange('') }} onFocus={() => setText(chosen ? null : '')} onBlur={() => setText(null)} />
      {matches.length > 0 && (
        <div className="list-group position-absolute w-100 shadow" style={{ zIndex: 5, maxHeight: '16rem', overflowY: 'auto' }}>
          {matches.map((o) => (
            <button type="button" key={o.value} className="list-group-item list-group-item-action small"
              onMouseDown={(e) => { e.preventDefault(); onChange(o.value); setText(null) }}>{o.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}
