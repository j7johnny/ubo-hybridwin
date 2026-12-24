// uBO Hybrid additions to the popup: compare this page in a browser running
// the official extension, and note a problem. GPL-3.0-or-later.
// In uBlock Origin's panel the buttons are already in the markup, so that the
// popup gets its final size at once; in uBO Lite's popup they are created here.
const zh = [ chrome.i18n.getMessage('@@ui_locale'), chrome.i18n.getUILanguage(), navigator.language ].some(l => /^zh/i.test(l ?? '')) || [ '關於', '关于' ].includes(chrome.i18n.getMessage('aboutPageName'));
const L = zh
    ? { ubol: '用 uBO Lite 對照', firefox: '用 Firefox uBO 對照', note: '記錄問題', started: '已啟動', first: '已啟動：請在商店頁加入官方擴充功能' }
    : { ubol: 'Compare: uBO Lite', firefox: 'Compare: Firefox uBO', note: 'Note a problem', started: 'Started', first: 'Started: add the official extension from the store page' };
const box = document.getElementById('hybridTools');
const wantedTab = parseInt(new URLSearchParams(location.search).get('tabId') ?? '', 10);
const tab = Number.isNaN(wantedTab) ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0] : await chrome.tabs.get(wantedTab).catch(( ) => undefined);
const url = /^https?:\/\//.test(tab?.url ?? '') ? tab.url : '';
const button = (id, label, onClick) => {
    let b = document.getElementById(id);
    if ( b === null ) { b = document.createElement('button'); b.type = 'button'; b.id = id; box.append(b); }
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
};
let status = box.querySelector('.hybridStatus');
if ( status === null ) { status = document.createElement('span'); status.className = 'hybridStatus'; }
const compare = target => async ( ) => {
    const r = await chrome.runtime.sendMessage({ what: 'hybrid:companion:compare', arg: { target, url } });
    status.textContent = r?.error ? r.error : (r.firstRun ? L.first : L.started);
};
button('hybridNote', L.note, ( ) => {
    let hostname = '';
    try { hostname = new URL(url).hostname; } catch { /* not a web page */ }
    chrome.tabs.create({ url: chrome.runtime.getURL(`hybrid/diag.html#note=${encodeURIComponent(hostname)}`) });
});
const state = await chrome.runtime.sendMessage({ what: 'hybrid:companion:getState' }).catch(( ) => undefined);
const canCompare = state?.status === 'connected' && url !== '';
for ( const [ id, label, target ] of [ [ 'hybridCmpUbol', L.ubol, 'ubol' ], [ 'hybridCmpFirefox', L.firefox, 'ubo-firefox' ] ] ) {
    const existing = document.getElementById(id);
    if ( canCompare === false ) { if ( existing ) { existing.style.display = 'none'; } continue; }
    const b = button(id, label, compare(target));
    b.style.visibility = 'visible';
}
box.append(status);
