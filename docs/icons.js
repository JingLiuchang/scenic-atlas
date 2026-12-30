(() => {
const paths={
lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
album:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="15.5" cy="9" r="1.6"/><path d="m3 17 6-6 7 7 2-2 3 2"/>',
heart:'<path d="M12 20.5 4.4 13C-2 6.3 6.6-.5 12 6c5.4-6.5 14 0.3 7.6 7Z"/>',
play:'<path d="m7 4 13 8-13 8Z"/>',
pause:'<path d="M8 5v14M16 5v14"/>',
save:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
upload:'<path d="M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',
cloud:'<path d="M7 18H5a4 4 0 0 1-.5-8 7.5 7.5 0 0 1 14.4-.6A4.5 4.5 0 0 1 19 18h-2M8 15l4-4 4 4m-4-4v11"/>',
star:'<path d="m12 2 3.1 6.4 7.1 1-5.1 5 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5.1-5 7.1-1Z"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
link:'<path d="m9 15 6-6M8.5 10 5 13.5a4 4 0 0 0 5.5 5.6l3.5-3.6M10 8.5 13.5 5a4 4 0 1 1 5.6 5.5L15.5 14"/>',
pencil:'<path d="M13 6 3 16v5h5L21 8a2.2 2.2 0 0 0 0-3l-2-2a2.2 2.2 0 0 0-3 0L13 6Zm0 0 5 5"/>',
up:'<path d="M12 20V4m-7 7 7-7 7 7"/>',
down:'<path d="M12 4v16m-7-7 7 7 7-7"/>',
copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>',

compass:'<circle cx="12" cy="12" r="9"/><path d="m16.4 7.6-2.8 6-6 2.8 2.8-6Z"/>',
foot:'<path d="M8.3 4.2c2 .4 2.5 3.8 1.7 6.2-.6 2-2.2 2.5-3.6 1.8C4.8 11.4 4.7 9 5.1 7c.4-1.9 1.4-3.2 3.2-2.8Zm-.6 10.3c1 .6 1.1 2.1.4 3.2-.6 1-1.6 1.1-2.4.4-1-.9-.9-2.1-.3-3.1.6-.8 1.5-.9 2.3-.5ZM16.5 7c2-.2 3.1 2.7 3.4 5.1.2 2.1-.9 3.5-2.5 3.4-1.8 0-2.7-2.2-3-4.2-.4-2.2.4-4 2.1-4.3Zm1.6 10.4c1.3-.1 2 1 1.9 2.2-.1 1.2-.9 2-2 1.9-1-.1-1.5-1.2-1.5-2.3.1-1 .6-1.7 1.6-1.8Z"/>',
house:'<path d="m3 10 9-7 9 7M5 9v11h14V9M10 20v-6h4v6"/>','chev-down':'<path d="m6 9 6 6 6-6"/>',chev:'<path d="m9 6 6 6-6 6"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',sliders:'<path d="M3 6h8m5 0h5M3 12h2m5 0h11M3 18h10m5 0h3"/><circle cx="13.5" cy="6" r="2.5"/><circle cx="7.5" cy="12" r="2.5"/><circle cx="15.5" cy="18" r="2.5"/>',reset:'<path d="M3.5 11a8.5 8.5 0 1 1 2.4 7M3.5 5v6h6"/>',globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4.1" ry="9"/><path d="M3 12h18"/>',layers:'<path d="m3 9 9-5 9 5-9 5ZM3 13l9 5 9-5M4 17l8 4 8-4"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',close:'<path d="m6 6 12 12m0-12L6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',fit:'<path d="M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4"/><circle cx="12" cy="12" r="3"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',mountain:'<path d="m2 19 8-14 5 8 3-5 5 11Zm5-8 3 2 2-3"/>',leaf:'<path d="M4 15C4 6 14 7 20 3c1 9-2 16-10 16-3 0-6-1-6-4Zm0 6 11-11"/>',temple:'<path d="m3 8 9-5 9 5Zm1 12h16M6 10v7m4-7v7m4-7v7m4-7v7"/>',check:'<path d="m4.5 12.5 5 5 10-11"/>',bookmark:'<path d="M6 4h12v17l-6-4-6 4Z"/>',train:'<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M12 5v6m-5 10 3-3m7 3-3-3M8 15h1m6 0h1"/>',route:'<circle cx="6" cy="5" r="2"/><circle cx="18" cy="19" r="2"/><path d="M8 5h6a4 4 0 0 1 0 8H9a3 3 0 1 0 0 6h7"/>',car:'<path d="m4 11 2-6h12l2 6M3 11h18v7H3Zm2 7v2m14-2v2M6 14h2m8 0h2"/>',book:'<path d="M3 4c4-1 7 0 9 2 3-2 6-3 9-2v15c-3-1-6 0-9 2-2-2-5-3-9-2ZM12 6v15"/>',tag:'<path d="m3 3 8 1 10 10-7 7L4 11Z"/><circle cx="8" cy="8" r="1"/>',external:'<path d="M13 4h7v7m0-7L9 15M9 5H4v15h15v-5"/>',back:'<path d="m14 5-7 7 7 7"/>',camera:'<path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/>',locate:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>',map:'<path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3ZM9 3v15m6-12v15"/>',flag:'<path d="M5 21V4c6-4 8 4 15 0v10c-7 4-9-4-15 0"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',swap:'<path d="M3 8h16l-4-4m6 12H5l4 4"/>',trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'};
window.ic=(name)=>'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||'')+'</svg>';
document.querySelectorAll('[data-ic]').forEach(el=>el.outerHTML=ic(el.dataset.ic));
})();
