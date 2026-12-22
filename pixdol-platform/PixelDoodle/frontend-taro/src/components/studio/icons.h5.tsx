const drawings = {
  close: 'm6 6 12 12M6 18 18 6',
  draft: 'M3 12a9 9 0 1 1 2.5 6.2M3 5v7h6m3-5v5l3 2',
  pen: 'm4 16 12-12a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1 1-5ZM14 6l4 4',
  eyedropper: 'M4 16 14 6l4 4L8 20l-5 1 1-5Zm9-11 6 6m-4-4 3-4a2.1 2.1 0 0 1 3 3l-4 3',
  eraser: 'm11 20 10-10L14 3 3 14v2l4 4h14M8 9l7 7',
  fill: 'm3 12 8-8 9 9-8 8h-2l-7-7zm4-10 6 6M3 13h17m0 4-1 2a1.5 1.5 0 1 0 2 0Z',
  select: 'M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4m5-3 3 3 5-6',
  pan: 'M12 2v20M2 12h20M9 5l3-3 3 3m4 4 3 3-3 3M9 19l3 3 3-3M5 9l-3 3 3 3',
  mirror: 'M12 3v18M8 6l-6 12h6ZM16 6l6 12h-6Z',
  rotate: 'M20 10a8 8 0 1 0 0 5m0-11v6h-6',
  spark: 'm10 4 2.5 7L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2ZM19 2v6m-3-3h6'
}

export function StudioIcon({ name }: {name:keyof typeof drawings}) {
  return <svg aria-hidden="true" className="ps-icon" width="22" height="22" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={drawings[name]} />
  </svg>
}
