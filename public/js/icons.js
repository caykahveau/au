// Uygulamanın çizgi ikon seti (24x24, currentColor). Emoji yerine bunlar kullanılır.
const gear = (() => {
  const pts = [];
  for (let k = 0; k < 8; k++) {
    for (const [da, r] of [[-14, 7.3], [-9, 9.6], [9, 9.6], [14, 7.3]]) {
      const a = (k * 45 + da) * Math.PI / 180;
      pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`);
    }
  }
  return `<path d="M${pts.join('L')}Z"/><circle cx="12" cy="12" r="3"/>`;
})();

const P = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17v.2"/>',
  glass: '<path fill="#c0502a" stroke="none" d="M7.1 6.8h9.8c-.6 1.8-2.4 2.7-2.4 4.4 0 1.8 2.5 3.4 1.6 7.1H7.9c-.9-3.7 1.6-5.3 1.6-7.1 0-1.7-1.8-2.6-2.4-4.4Z"/><path d="M6.5 3h11c0 4-3 5.3-3 8.2s2.6 3.6 1.6 7.6H7.9c-1-4 1.6-4.7 1.6-7.6S6.5 7 6.5 3Z"/><path d="M3 20.2c3 1.9 15 1.9 18 0"/>',
  cup: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H16.5M8 3v3M12 3v3M4 22h14"/>',
  chat: '<path d="M4 5h16v11H10l-5 4v-4H4Z"/><path d="M8 9h8M8 12h5"/>',
  clip: '<path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-3-3l7.5-7.5"/>',
  send: '<path d="M3 11.5L21 3l-7 18-3-7.5ZM11 13.500L21 3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/>',
  bell: '<path d="M4 18h16M6 18a6 6 0 0 1 12 0M12 12V9M9 9h6M3 21h18"/>',
  alert: '<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4ZM10 21h4"/>',
  mute: '<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4ZM10 21h4M3 3l18 18"/>',
  list: '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  gear,
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5a3.5 3.5 0 0 1 0 6.5M17 14a6 6 0 0 1 4.5 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  staff: '<circle cx="12" cy="7" r="3.5"/><path d="M5 21a7 7 0 0 1 14 0M9 15.5l3 2.5 3-2.5"/>',
  staffF: '<circle cx="12" cy="7" r="3.5"/><path d="M8.5 7c-.3 3-1 4.5-2.5 5M15.5 7c.3 3 1 4.5 2.5 5M5 21a7 7 0 0 1 14 0"/>',
  chart: '<path d="M4 3v18h17M8 17v-5M13 17V7M18 17v-8"/>',
  cart: '<path d="M3 4h2.5l2.5 11h10l2.5-8H7"/><circle cx="10" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16ZM13 7l4 4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  okCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  note: '<path d="M4 5h16v11H11l-5 4v-4H4Z"/><path d="M8 9h8M8 12h5"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3Z"/><circle cx="12" cy="13" r="3.5"/>',
  noImage: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M3 3l18 18"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  finger: '<path d="M7 19c1-2 1-4 1-7a4 4 0 0 1 8 0c0 3 0 6-1 9M4.500 15c.5-1 .5-2 .5-3a7 7 0 0 1 14 0v3M12 12c0 4-.5 6-2 9"/>',
  out: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  warn: '<path d="M12 4l9.5 16.5h-19ZM12 10v4M12 17.5v.2"/>',
  block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  play: '<path d="M7 4l13 8-13 8Z"/>',
  box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5ZM3 8l9 5 9-5M12 13v8"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.5-5.800M20 3v5h-5"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  star: '<path d="M12 3l2.700 5.6 6.1.8-4.500 4.2 1.1 6.1L12 16.800l-5.400 2.900 1.100-6.100-4.500-4.200 6.100-.8Z"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500Z"/>',
  lunch: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 3v18M17 21V3c-3 2-3 8-3 11h3"/>',
  soup: '<path d="M3 11h18a9 8 0 0 1-18 0ZM8 21h8M9 3c-1.5 2 1.5 3 0 5M13 3c-1.5 2 1.5 3 0 5"/>',
  main: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/>',
  side: '<path d="M3 12h18a9 8 0 0 1-18 0ZM6 12a3 3 0 0 1 4-4 3.5 3.5 0 0 1 6-1 3 3 0 0 1 2 5"/>',
  sweet: '<path d="M4 21h16M5 21v-7h14v7M5 17c2 1.5 3-1 4.5 0s3 1 5 0 3 1 4.5 0M12 14v-4M12 7v.2"/>',
  fruit: '<path d="M12 8c-3-3-8-1-8 4 0 4 3 9 5.5 9 1 0 1.5-.5 2.5-.5s1.5.5 2.5.5C17 21 20 16 20 12c0-5-5-7-8-4ZM12 8c0-3 1.5-4.5 4-5"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.5M12 12h.5M16 12h.5M8 17h.5M12 17h.5M16 17h.5"/>',
};

// Satır içi ikon. size: piksel ya da CSS ölçüsü (varsayılan yazı boyuna uyar).
export function ic(name, size = '1.15em') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ic ic-' + name);
  s.setAttribute('aria-hidden', 'true');
  s.style.width = s.style.height = typeof size === 'number' ? size + 'px' : size;
  s.innerHTML = P[name] || '';
  return s;
}
