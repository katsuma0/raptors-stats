// Inline SVG icons and brand motifs. All drawn for this site (24×24 grid, 1.75 stroke).
// icon('calendar') → <svg class="icon icon--calendar" aria-hidden="true">…</svg>

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Eleven-point maple leaf, centred on 0,0 (viewBox -56 -58 112 112). */
export const LEAF_PATH =
  'M0,-54L8,-38L17,-42L13,-15L28,-30L31,-21L46,-25L41,-11L51,-5L28,15L31,25L2.4,21L3.2,50L-3.2,50L-2.4,21L-31,25L-28,15L-51,-5L-41,-11L-46,-25L-31,-21L-28,-30L-13,-15L-17,-42L-8,-38Z';
export const LEAF_VIEWBOX = '-56 -58 112 112';

const STROKE = {
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  'calendar-plus': '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 12.75v5M9.5 15.25h5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pin: '<path d="M12 21s-6.5-5.4-6.5-10.4a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.25"/>',
  tv: '<rect x="3" y="6.5" width="18" height="11.5" rx="2"/><path d="M8.5 21h7M9 3.5l3 3 3-3"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4.5"/>',
  'arrow-right': '<path d="M4 12h16M14 6l6 6-6 6"/>',
  'arrow-left': '<path d="M20 12H4M10 6l-6 6 6 6"/>',
  'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
  'arrow-down': '<path d="M12 4v16M6 14l6 6 6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-left': '<path d="m15 6-6 6 6 6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  share: '<path d="M12 15V4M8 7.5 12 3.5l4 4M6 11.5H5a1 1 0 0 0-1 1V19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6.5a1 1 0 0 0-1-1h-1"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.600l-1.200 1.200M14 10a4.5 4.5 0 0 0-6.400 0l-3 3A4.5 4.5 0 0 0 11 19.400l1.200-1.200"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.25"/><rect x="13.5" y="4" width="6.500" height="6.500" rx="1.25"/><rect x="4" y="13.5" width="6.500" height="6.500" rx="1.25"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.25"/>',
  rows: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  table: '<rect x="3.5" y="4.500" width="17" height="15" rx="2"/><path d="M3.500 9.500h17M3.500 14.500h17M9.500 9.500v10"/>',
  users: '<circle cx="9" cy="8.500" r="3.250"/><path d="M2.750 19.500c.4-3.300 3-5.250 6.250-5.250s5.850 1.950 6.250 5.250M16 5.600a3.250 3.250 0 0 1 0 5.800M18.250 14.700c1.700.750 2.750 2.400 3 4.800"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/>',
  trend: '<path d="M3.500 17 9 11.500l4 4L20.500 8M15 8h5.500v5.500"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H4.500v1A3.500 3.500 0 0 0 8 10.500M16 6h3.500v1a3.500 3.500 0 0 1-3.500 3.500M12 13v4M8.500 20h7M10 17h4"/>',
  flame: '<path d="M12 21c3.600 0 6-2.500 6-5.800 0-2.300-1.200-3.900-2.400-5.500-.5 1.300-1.200 2-2.100 2.300.3-3.100-.8-6.300-3.900-8.500.2 2.500-.9 4.100-2.100 5.700C6.300 10.800 6 12.800 6 15.200 6 18.500 8.400 21 12 21z"/>',
  bolt: '<path d="M13 3 5 13.500h6L10 21l8.500-11h-6.250L13 3z"/>',
  home: '<path d="M4 11 12 4l8 7v8.500a.5.5 0 0 1-.5.5H15v-6H9v6H4.500a.5.5 0 0 1-.5-.5V11z"/>',
  plane: '<path d="M21 4 3 11l6.500 2.500M21 4l-5.500 16-4-6.500M21 4 9.500 13.500"/>',
  info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5.500M12 7.750v.25"/>',
  refresh: '<path d="M20 5v5h-5M4 19v-5h5M19.400 10A8 8 0 0 0 5.200 8.200M4.600 14a8 8 0 0 0 14.200 1.800"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15l1.500-2zM10 20.500a2.200 2.200 0 0 0 4 0"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  ball: '<circle cx="12" cy="12" r="8.750"/><path d="M3.250 12h17.500M12 3.250v17.500M5.800 5.800c2.300 2 3.200 4 3.200 6.200s-.9 4.200-3.200 6.200M18.200 5.800C15.900 7.800 15 9.800 15 12s.9 4.200 3.200 6.200"/>',
  target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><circle cx="12" cy="12" r=".75" fill="currentColor"/>',
  newspaper: '<path d="M5 5h11v14H6.500A1.500 1.500 0 0 1 5 17.500V5zM16 9h3v8.500a1.500 1.500 0 0 1-3 0M8 9h5M8 12.500h5M8 16h3"/>',
  film: '<rect x="3.500" y="5" width="17" height="14" rx="2"/><path d="M3.500 9.500h17M8 5l-2 4.500M13 5l-2 4.500M18 5l-2 4.500"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  swap: '<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>',
};

const FILL = {
  play: '<path d="M8 5.200v13.600a.6.6 0 0 0 .92.500l10.600-6.800a.6.6 0 0 0 0-1L8.920 4.700A.6.6 0 0 0 8 5.200z"/>',
  pause: '<rect x="6.500" y="5" width="4" height="14" rx="1"/><rect x="13.500" y="5" width="4" height="14" rx="1"/>',
  star: '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.050 5.900L12 16.900l-5.250 2.800L7.800 13.800 3.500 9.700l5.900-.8L12 3.500z"/>',
};

/**
 * Build an icon element.
 * @param {string} name
 * @param {{ size?: number, label?: string, class?: string }} [opts]  label → accessible name (otherwise decorative)
 */
export function icon(name, { size = 20, label = null, class: cls = '' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('class', `icon icon--${name} ${cls}`.trim());
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }
  if (name === 'leaf') {
    svg.setAttribute('viewBox', LEAF_VIEWBOX);
    svg.setAttribute('fill', 'currentColor');
    svg.innerHTML = `<path d="${LEAF_PATH}"/>`;
  } else if (FILL[name]) {
    svg.setAttribute('fill', 'currentColor');
    svg.innerHTML = FILL[name];
  } else {
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = STROKE[name] || STROKE.dot;
  }
  return svg;
}

/** Stand-alone maple leaf SVG (decorative unless label is given). */
export function leaf({ size = 24, label = null, class: cls = '' } = {}) {
  return icon('leaf', { size, label, class: cls });
}

/** The leaf as a data: URI for CSS masks / backgrounds. */
export function leafDataUri(color = '#000') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LEAF_VIEWBOX}"><path fill="${color}" d="${LEAF_PATH}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export const ICON_NAMES = [...Object.keys(STROKE), ...Object.keys(FILL), 'leaf'];
