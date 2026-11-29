// Platform logos and the app's own mark, drawn inline. Static markup only: nothing from chat or the network goes through here.

const LOGOS = {
  twitch: '<path fill="#9146ff" d="M3 2l-1.5 4v14h5v3h3l3-3h4l6-6V2z"/><path fill="#fff" d="M19 13l-3.5 3.5H11l-3 3V16.500H4.500V4H19z"/><path fill="#9146ff" d="M15 7.500h1.800v5H15zM10.500 7.500h1.800v5h-1.800z"/>',
  youtube: '<rect x="1.500" y="4.500" width="21" height="15" rx="4.500" fill="#ff1f1f"/><path fill="#fff" d="M10 8.800l5.200 3.200-5.200 3.200z"/>',
  tiktok: '<g fill="none"><path fill="#25f4ee" d="M15.700 2.500c.3 2.400 1.700 3.900 4 4.100v3a7 7 0 0 1-4-1.300v6.300a6 6 0 1 1-6-6v3.200a2.800 2.800 0 1 0 2.800 2.800V2.500z" transform="translate(-0.900 .6)"/><path fill="#fe2c55" d="M15.700 2.500c.3 2.400 1.700 3.900 4 4.100v3a7 7 0 0 1-4-1.300v6.300a6 6 0 1 1-6-6v3.200a2.800 2.800 0 1 0 2.800 2.800V2.500z" transform="translate(.9 -.6)"/><path fill="#fff" d="M15.700 2.500c.3 2.400 1.700 3.900 4 4.100v3a7 7 0 0 1-4-1.300v6.300a6 6 0 1 1-6-6v3.200a2.800 2.800 0 1 0 2.800 2.800V2.500z"/></g>',
  flame: '<defs><linearGradient id="fl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4b5fd"/><stop offset="1" stop-color="#6d28d9"/></linearGradient></defs><path fill="url(#fl)" d="M12.500 1c.6 3.600 6 6.300 6 12.300a6.500 6.500 0 0 1-13 0c0-2.300 1.100-4 2.600-5.300.2 2 1 3.200 2.300 3.800C10 7.500 10.600 3.800 12.500 1z"/><path fill="#fff" fill-opacity=".35" d="M12 14c1.300 1 2.300 2.200 2.300 3.600a2.300 2.300 0 0 1-4.600 0c0-1.400 1-2.600 2.300-3.600z"/>',
  rocket: '<defs><linearGradient id="rk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4b5fd"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><path fill="url(#rk)" d="M20.800 2.500c-4.700 0-8.700 2.100-11.600 5.600L6 8.300 3 12.500l4 .4 1.500 1.500.4 4 4.200-3 .2-3.200c3.500-2.900 5.600-6.900 5.600-11.700z"/><circle cx="15.300" cy="8.700" r="1.800" fill="#1a1431"/><path fill="#a78bfa" d="M7.500 14.500c-1.700.4-3 1.700-3.500 4.500 2.800-.5 4.100-1.800 4.500-3.500z"/>',
};

export function logo(name, size = 24) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('width', size);
  el.setAttribute('height', size);
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = LOGOS[name] || ''; // Fixed strings above, never user content.
  return el;
}
