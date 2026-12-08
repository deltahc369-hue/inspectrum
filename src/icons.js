/*
 * Kumpulan ikon SVG (stroke mengikuti currentColor).
 * Dipakai lewat helper icon(name, size) di dom.js.
 */

export const ICONS = {
  brand: `
    <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="url(#g)"/>
    <path d="M8 9.5a4 4 0 0 1 8 0v.5H8z" fill="#3ddc84"/>
    <path d="M8.8 6.8 7.6 5M15.2 6.8 16.4 5" stroke="#3ddc84" stroke-width="1.2"/>
    <circle cx="10" cy="8.6" r=".65" fill="#0b1220"/>
    <circle cx="14" cy="8.6" r=".65" fill="#0b1220"/>
    <circle cx="15.5" cy="14.5" r="3.1" stroke="#fff" stroke-width="1.5" fill="none"/>
    <path d="m17.8 16.8 2.6 2.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>
    <defs><linearGradient id="g" x1="2" y1="2" x2="22" y2="22"><stop stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs>`,
  elements: `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>`,
  console: `<path d="m5 7 4 5-4 5"/><path d="M12 17h7"/>`,
  network: `<path d="M3 12h4l2.5-7 4.5 14 2.5-7H21"/>`,
  sources: `<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/><path d="m9 13-2 2 2 2M15 13l2 2-2 2"/>`,
  application: `<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/>`,
  device: `<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18.5h2"/>`,
  settings: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.97 4.6 1.7 1.7 0 0 0 10 3.05V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.88V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>`,
  refresh: `<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>`,
  inspect: `<path d="m3 3 7.5 18 2.5-7 7-2.5z"/>`,
  camera: `<path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/>`,
  power: `<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>`,
  close: `<path d="M18 6 6 18M6 6l12 12"/>`,
  search: `<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>`,
  trash: `<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  play: `<path d="m7 4 13 8-13 8z"/>`,
  pause: `<path d="M8 4v16M16 4v16"/>`,
  stepOver: `<path d="M4 12a8 8 0 1 1 8 8"/><path d="m9 16 3 4 3-4"/><path d="M20 12V4"/>`,
  stepInto: `<path d="M12 3v13"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/>`,
  stepOut: `<path d="M12 21V8"/><path d="m7 13 5-5 5 5"/><path d="M5 3h14"/>`,
  copy: `<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>`,
  download: `<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>`,
  external: `<path d="M14 3h7v7M21 3l-9 9"/><path d="M19 13v7H4V5h7"/>`,
  arrowLeft: `<path d="M19 12H5M11 18l-6-6 6-6"/>`,
  arrowRight: `<path d="M5 12h14M13 6l6 6-6 6"/>`,
  arrowUp: `<path d="M12 19V5M6 11l6-6 6 6"/>`,
  arrowDown: `<path d="M12 5v14M6 13l6 6 6-6"/>`,
  chevronDown: `<path d="m6 9 6 6 6-6"/>`,
  chevronRight: `<path d="m9 6 6 6-6 6"/>`,
  chevronLeft: `<path d="m15 6-6 6 6 6"/>`,
  check: `<path d="m4 12 5 5L20 6"/>`,
  warning: `<path d="M10.3 3.5 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.5a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>`,
  wifi: `<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10.5 10.5 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0"/><path d="M12 19h.01"/>`,
  usb: `<circle cx="12" cy="20" r="2"/><path d="M12 18V4M12 7l-3-3M12 7l3-3M12 13l-4-2M12 13l4-2M8 11v2M16 11v2"/>`,
  android: `<path d="M5 16a7 7 0 0 1 14 0z"/><path d="M8 10 6.8 7.8M16 10l1.2-2.2"/><path d="M8.5 13h.01M15.5 13h.01"/><path d="M5 16v2M19 16v2"/>`,
  folder: `<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`,
  globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>`,
  cookie: `<path d="M21 12a9 9 0 1 1-9-9 4 4 0 0 0 4 4 4 4 0 0 0 4 4 1 1 0 0 0 1 1z"/><path d="M8 9h.01M8 15h.01M12 13h.01M16 15h.01"/>`,
  storage: `<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
  edit: `<path d="m16.5 3.5 4 4L8 20H4v-4z"/><path d="m14 6 4 4"/>`,
  eye: `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
  more: `<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>`,
  clear: `<path d="M4 20h16"/><path d="m6 16 9-9 5 5-9 9H7z"/><path d="m12 10 5 5"/>`,
  record: `<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>`,
  save: `<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M7 3v7h9V3M7 21v-7h10v7"/>`,
  link: `<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7L13 18"/>`,
  key: `<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 3l4 4M14 6l4 4"/>`,
  shield: `<path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>`,
  terminal: `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>`,
  fullscreen: `<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>`,
  rotate: `<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>`,
  keyboard: `<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/>`,
  tap: `<circle cx="12" cy="12" r="3"/><path d="M12 2a10 10 0 0 1 10 10M2 12A10 10 0 0 1 12 2M12 22A10 10 0 0 1 2 12M22 12a10 10 0 0 1-10 10"/>`,
  layers: `<path d="m12 2 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/>`,
  code: `<path d="m8 6-6 6 6 6M16 6l6 6-6 6"/>`,
  filter: `<path d="M3 4h18l-7 8v7l-4 2v-9z"/>`,
  bug: `<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M4 9h4M16 9h4M4 14h4M16 14h4M8 6 6 4M16 6l2-2M9 20l-2 2M15 20l2 2"/>`,
  database: `<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/>`,
  home: `<path d="m3 11 9-8 9 8"/><path d="M5 10v11h14V10"/>`,
  back: `<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 5 5v5"/>`,
  forward: `<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0-5 5v5"/>`,
  drop: `<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>`,
  panelRight: `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>`,
  grid: `<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>`,
  command: `<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>`
};

export const LOGO_SVG = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${ICONS.brand}</svg>`;

export function iconSvg(name, size = 18, className = '') {
  const body = ICONS[name] || ICONS.info;
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
