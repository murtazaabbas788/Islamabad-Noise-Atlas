// Original SVG line icons. Site symbols describe place type, colour describes dB.
const symbols = {
 traffic:'M3 16v-5l2-6h14l2 6v5H3Zm2 0v3m14-3v3M3 11h18M6 14h2m8 0h2',
 commercial:'M3 10l2-6h14l2 6M4 12v8h16v-8M3 10q2 5 6 0 3 5 6 0 4 5 6 0M10 20v-5h4v5',
 residential:'M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9',
 educational:'m2 9 10-5 10 5-10 5L2 9Zm4 3v5q6 5 12 0v-5m3-2v6',
 hospital:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
 park:'M12 2 5 11h3l-5 6h18l-5-6h3ZM12 17v5',
 dashboard:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 layers:'m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
 analysis:'M3 21V4m0 17h19M7 16v-4m6 4V5m6 11V9',
 export:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 sources:'M3 4q6-2 9 1 3-3 9-1v16q-5-2-9 0-4-2-9 0ZM12 5v15',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
 left:'m15 5-7 7 7 7', down:'m6 9 6 6 6-6',
 focus:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 full:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
 morning:'M2 17h20M4 21h16M6 17a6 6 0 1 1 12 0M12 3v4m-8 1 2 2m14-2-2 2',
 afternoon:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 evening:'M2 17h20M5 21h14M6 17a6 6 0 1 1 12 0M12 2v6M9 5l3 3 3-3',
 night:'M21 15A10 10 0 0 1 9 3a9 9 0 1 0 12 12Z',
 roads:'m7 3-4 18M17 3l4 18M12 4v3m0 4v3m0 4v3',
 boundary:'M4 5l11-2 6 10-9 8-9-4Z', noise:'M3 10v4m5-9v14m5-17v20m5-15v10m4-7v4',
 pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15',
 check:'m4 12 5 5L20 6'
};
function icon(name,size=18){
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+(symbols[name]||symbols.pin)+'"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
