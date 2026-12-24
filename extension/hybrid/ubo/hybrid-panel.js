// uBO Hybrid additions inside uBlock Origin's popup panel: the per-site
// filtering mode (a uBO Lite concept that this build keeps). GPL-3.0-or-later.
// The control is already in the markup (see tools/transform-hybrid.mjs) so
// that the popup gets its final size at once; this fills it in.
const zh = [ chrome.i18n.getMessage('@@ui_locale'), chrome.i18n.getUILanguage(), navigator.language ].some(l => /^zh/i.test(l ?? '')) || [ '關於', '关于' ].includes(chrome.i18n.getMessage('aboutPageName'));
const L = zh
    ? { label: '此網站的過濾模式', modes: [ '不過濾', '基本（僅網路規則）', '最佳（＋指令碼與特定隱藏）', '完整（＋通用隱藏）' ], tip: '「完整」最接近 uBlock Origin 的預設行為。上方的電源按鈕等同於切到「不過濾」。' }
    : { label: 'Filtering mode on this site', modes: [ 'No filtering', 'Basic (network rules only)', 'Optimal (+ scriptlets, specific hiding)', 'Complete (+ generic hiding)' ], tip: '“Complete” is closest to what uBlock Origin does by default. The power button above is the same as “No filtering”.' };
const box = document.getElementById('hybridMode');
const select = document.getElementById('hybridModeSelect');
box.querySelector('span').textContent = L.label;
box.title = L.tip;
[ ...select.options ].forEach((o, i) => { o.textContent = L.modes[i]; });
// Like the panel itself, accept ?tabId= (the panel opened in a tab rather than as a popup).
const tabId = parseInt(new URLSearchParams(location.search).get('tabId') ?? '', 10);
const data = await chrome.runtime.sendMessage({ what: 'hybrid:popupPanel', msg: { what: 'getPopupData', tabId: Number.isNaN(tabId) ? undefined : tabId } }).catch(( ) => undefined);
if ( data && /^https?:/.test(data.rawURL) ) {
    select.value = String(data.hybridMode);
    select.disabled = false;
    select.addEventListener('change', async ( ) => {
        select.disabled = true;
        const level = Number(select.value);
        const actual = await chrome.runtime.sendMessage({ what: 'setFilteringMode', hostname: new URL(data.rawURL).hostname, level });
        if ( actual !== level ) { select.value = String(actual); }
        // The panel reads its state once; show it again from the new state.
        location.reload();
    });
} else {
    box.style.display = 'none';
}
