// uBO Hybrid: one line at the top of a uBlock Origin dashboard pane saying how
// the pane differs in this build. GPL-3.0-or-later.
const zh = [ chrome.i18n.getMessage('@@ui_locale'), chrome.i18n.getUILanguage(), navigator.language ].some(l => /^zh/i.test(l ?? '')) || [ '關於', '关于' ].includes(chrome.i18n.getMessage('aboutPageName'));
const data = await chrome.runtime.sendMessage({ what: 'getOptionsPageData' }).catch(( ) => undefined);
const userScripts = data?.supportsUserScripts === true;
const NOTES = zh ? {
    whitelist: '此版本只接受主機名稱（例如 example.com）；網址、萬用字元與正規表示式形式的項目不會被儲存。子網域一併視為信任。',
    userFilters: '網路過濾規則會立即轉成瀏覽器規則。外觀過濾規則與 scriptlet 需要先在 chrome://extensions 的本擴充功能「詳細資料」開啟「允許使用者指令碼」' + (userScripts ? '（目前：已開啟）。' : '（目前：未開啟，這類規則不會生效）。') + ' HTML 過濾（##^）與 replace= 在 Chrome 無法實作。',
    lists: '內建清單包在擴充功能裡，隨新版本更新（「立即更新」會請常駐程式檢查新版）。在最下方「匯入」加入的清單由擴充功能自行下載、轉換並定期更新；其中的外觀規則與 scriptlet 同樣需要「允許使用者指令碼」' + (userScripts ? '（已開啟）。' : '（未開啟）。'),
} : {
    whitelist: 'This build accepts hostnames only (for example example.com); entries written as URLs, wildcards or regular expressions are not kept. Subdomains are trusted along with the hostname.',
    userFilters: 'Network filters become browser rules at once. Cosmetic filters and scriptlets need “Allow User Scripts” switched on for this extension on chrome://extensions' + (userScripts ? ' (currently on).' : ' (currently off: such filters have no effect).') + ' HTML filtering (##^) and replace= cannot be done in Chrome.',
    lists: 'Built-in lists are part of the extension and change with a new version (“Update now” asks the companion to look for one). Lists added under “Import” at the bottom are fetched, converted and refreshed by the extension itself; their cosmetic filters and scriptlets also need “Allow User Scripts”' + (userScripts ? ' (on).' : ' (off).'),
};
for ( const el of document.querySelectorAll('[data-hybrid-note]') ) { el.textContent = NOTES[el.dataset.hybridNote] ?? ''; }
