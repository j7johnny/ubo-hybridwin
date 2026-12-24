// uBO Hybrid additions to the popup: compare this page in a browser running
// the official extension, and note a problem. GPL-3.0-or-later.
const zh = chrome.i18n.getUILanguage().startsWith('zh');
const L = zh
    ? { ubol: '用 uBO Lite 對照', firefox: '用 Firefox uBO 對照', note: '記錄問題', started: '已啟動', first: '已啟動：請在商店頁加入官方擴充功能' }
    : { ubol: 'Compare: uBO Lite', firefox: 'Compare: Firefox uBO', note: 'Note a problem', started: 'Started', first: 'Started: add the official extension from the store page' };
const box = document.getElementById('hybridTools');
const status = document.createElement('span');
status.className = 'hybridStatus';
const wantedTab = parseInt(new URLSearchParams(location.search).get('tabId') ?? '', 10);
const tab = Number.isNaN(wantedTab) ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0] : await chrome.tabs.get(wantedTab).catch(( ) => undefined);
const url = /^https?:\/\//.test(tab?.url ?? '') ? tab.url : '';
const button = (label, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', onClick);
    box.append(b);
    return b;
};
const compare = target => async ( ) => {
    const r = await chrome.runtime.sendMessage({ what: 'hybrid:companion:compare', arg: { target, url } });
    status.textContent = r?.error ? r.error : (r.firstRun ? L.first : L.started);
};
const state = await chrome.runtime.sendMessage({ what: 'hybrid:companion:getState' }).catch(( ) => undefined);
if ( state?.status === 'connected' && url !== '' ) {
    button(L.ubol, compare('ubol'));
    button(L.firefox, compare('ubo-firefox'));
}
button(L.note, ( ) => {
    let hostname = '';
    try { hostname = new URL(url).hostname; } catch { /* not a web page */ }
    chrome.tabs.create({ url: chrome.runtime.getURL(`hybrid/diag.html#note=${encodeURIComponent(hostname)}`) });
});
box.append(status);
