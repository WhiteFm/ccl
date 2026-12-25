const paths = {
  user:'<circle cx="12" cy="7.5" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  book:'<path d="M12 6C8 3 4 4 2 4v15c3-.5 7-.5 10 2 3-2.5 7-2.5 10-2V4c-2 0-6-1-10 2v15"/>',
  feather:'<path d="M3 21 16 8m-9 9 2-9 4.5-4.5a5 5 0 0 1 7 7L17 14h-5l2 2-7 1Z"/>',
  right:'<path d="m9 5 7 7-7 7"/>', left:'<path d="m15 5-7 7 7 7"/>',
  arrow:'<path d="M3 12h18m-7-7 7 7-7 7"/>',
  back:'<path d="M21 12H3m7-7-7 7 7 7"/>',
  check:'<path d="m4 12 5 5L20 6"/>', close:'<path d="m6 6 12 12M6 18 18 6"/>',
  heart:'<path d="M20 5.8a5.6 5.6 0 0 0-8 .4 5.6 5.6 0 0 0-8-.4c-5.3 5.3 2.4 11 8 15 5.6-4 13.3-9.7 8-15Z"/>',
  shield:'<path d="M12 2c-2 2-5 3-9 3 0 8 1 12 9 17 8-5 9-9 9-17-4 0-7-1-9-3Z"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',
  copy:'<rect x="7" y="7" width="13" height="14" rx="1"/><path d="M4 17H3V3h13v1"/>',
  menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
  star:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/>',
  exit:'<path d="M10 4H4v16h6M10 12h12m-5-5 5 5-5 5"/>',
  dice:'<path d="m12 1 10 5.5v11L12 23 2 17.5v-11Zm0 0L6 10l6 9 6-9Zm-6 9h12M2 17.5 6 10 2 6.5m20 11L18 10l4-3.5M2 17.5 12 19l10-1.5M12 19v4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  disk:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15h18m-4 2.5h1"/>',
  warning:'<path d="M12 3 2 21h20ZM12 10v4m0 3v.1"/>'
}
export function icon(name, size=20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.star}</svg>`
}
