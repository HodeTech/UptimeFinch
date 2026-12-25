const paths = {
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.4" ry="9.5"/><path d="M2.5 12h19"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  menu: '<path d="M3 7h18M3 16h18"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  play: '<circle cx="12" cy="12" r="9.75"/><path d="m10 8 6 4-6 4z" stroke="none" fill="currentColor"/>',
  bell: '<path d="M5.5 10a6.5 6.5 0 1 1 13 0c0 5 2.5 6.5 2.5 7.5H3c0-1 2.5-2.5 2.5-7.5ZM10 20.5q2 2 4 0M12 2v1.5"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  alert: '<path d="M12 5v9"/><circle cx="12" cy="18" r="1" fill="currentColor"/>',
  unknown: '<path d="M8 8a4 4 0 1 1 6 3.45Q12 12.7 12 14"/><circle cx="12" cy="18" r="1" fill="currentColor"/>',
  api: '<path d="m6.5 7-5 5 5 5m11-10 5 5-5 5M14.5 4l-5 16"/>',
  web: '<rect x="2" y="3.5" width="20" height="17" rx="3"/><path d="M2 9h20M6 6.25h.2M9 6.25h.2"/>',
  cloud: '<path d="M6.5 19a4.8 4.8 0 0 1-.8-9.53 6.5 6.5 0 0 1 12.65.8 4.4 4.4 0 1 1 .1 8.73z"/>',
  mail: '<rect x="2" y="4.5" width="20" height="15" rx="3"/><path d="m3 6 9 7 9-7"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5v-.5A1.5 1.5 0 0 0 13.5 3h-9A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H5"/>',
  pulse: '<path d="M1 12h5l3-8 5 16 3-8h6"/>',
  history: '<path d="M4 20V10m5 10V4m5 16v-7m5 7V7"/>',
  feather: '<path d="m3 21 13-13M6 18v-5l9-9a4.25 4.25 0 0 1 6 6l-4 4h-5l2.5 2.5L13 18Z"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  tune: '<path d="M3 7h3m4 0h11M3 17h11m4 0h3"/><circle cx="8" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  download: '<path d="M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5"/>',
};

export function icon(name) {
  if (!paths[name]) throw new Error(`Unknown icon: ${name}`);
  return `<svg class="icon ${name}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
