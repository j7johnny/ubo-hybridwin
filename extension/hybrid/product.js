// uBO Hybrid settings page: companion, updates, comparison browsers, problem notes.
// GPL-3.0-or-later.
const STR = {
    en: {
        loggerOpen: 'Open the logger', loggerHelp: 'uBlock Origin’s logger: every request of a tab, with the filter, rule or switch that stopped it. Requests are watched only while the logger is open. Cosmetic filters and scriptlets do not appear in it.',
        uiPopup: 'Toolbar popup: ', uiPopupUbo: 'uBlock Origin panel (counts, firewall)', uiPopupLite: 'uBO Lite panel (mode slider only)',
        uiPopupHelp: 'The uBlock Origin panel needs request counts, so the extension then watches which hosts each open tab contacts (kept in memory for the session, never sent). The uBO Lite panel does not.',
        liteTitle: 'Filtering mode and uBO Lite settings', liteDefaultMode: 'Default filtering mode: ', liteDashboard: 'Open uBO Lite’s own settings page',
        mode0: 'No filtering', mode1: 'Basic (network rules only)', mode2: 'Optimal (+ scriptlets, specific hiding)', mode3: 'Complete (+ generic hiding)',
        liteHelp: 'The filtering mode decides how much of each ruleset is applied on a site; the popup panel can change it per site. uBO Lite’s own settings page has the remaining options of the underlying extension (strict blocking, automatic reload, its developer tools).',
        liveTitle: 'Live list: uBlock Origin quick fixes',
        liveQuickFixes: 'Let the extension follow the official “quick fixes” list by itself (refreshed about every 12 hours)',
        liveUpdate: 'Refresh now',
        liveHelp: 'Quick fixes is the short list the uBlock Origin project changes most often, for sites such as YouTube. The built-in copy only changes with a new version of this extension. With this on, the extension downloads the list from ublockorigin.github.io, converts it itself and refreshes it on the list’s own schedule; the server sees your IP address. Most of that list consists of scriptlets, which take effect only when “Allow User Scripts” is switched on for this extension on chrome://extensions (Details). The same filters also remain in the built-in copy, so a filter the project has since removed keeps applying until the next version.',
        liveOn: l => `On. ${l.rules?.total ?? 0} browser rules from its network filters (scriptlets and cosmetic filters are not counted here)` + (l.time?.updated ? `; fetched ${new Date(l.time.updated).toLocaleString()}` : '; not fetched yet'),
        liveOff: 'Off.',
        liveUS: on => on ? ' “Allow User Scripts” is on.' : ' “Allow User Scripts” is OFF: only the network filters of the list apply.',
        compTitle: 'Companion program and updates',
        compEnabled: 'Use the companion program (notification-area icon, updates, comparison browsers)',
        compAuto: 'Check for a newer version once a day (contacts GitHub; nothing is installed automatically)',
        compCheck: 'Check now', compApply: 'Install the update', compRollback: 'Go back to the previous version',
        compHelp: 'The companion is the small Windows program in this package. Chrome starts it when the browser starts and stops it when the browser closes. Updates replace the files of this extension on disk and then reload it; your settings are kept. Without the companion everything else works, and you update by replacing the extension folder yourself.',
        connected: h => `Connected. Companion ${h.companionVersion}, package ${h.packageVersion ?? '?'}, folder: ${h.root}`,
        unavailable: e => `Companion not available${e ? ` (${e})` : ''}. Run install.cmd from the package if you want it.`,
        disabled: 'Companion is switched off here.', connecting: 'Connecting…',
        mismatch: (a, b) => ` Note: the browser runs extension ${a} but the companion's folder holds ${b}. Load the extension from the companion's "extension" folder.`,
        upNone: u => `Up to date (${u.current}); checked ${new Date(u.checkedAt).toLocaleString()}.`,
        upAvail: u => `Version ${u.latest} is available (you have ${u.current})${u.listsDate ? `; lists of ${u.listsDate}` : ''}.`,
        upTooOld: 'This update needs a newer companion: download the full package from the releases page.',
        upNever: 'Not checked yet.', working: 'Working…',
        justUpdated: j => (j.rollback ? `Went back from ${j.from} to ${j.to}` : `Updated from ${j.from} to ${j.to}`) + ` on ${new Date(j.at).toLocaleString()}.`,
        cmpTitle: 'Compare with the official extensions',
        cmpHelp: 'Opens a page in a separate browser window with its own throwaway profile, kept in this package\'s data folder: Google Chrome with official uBO Lite, or Firefox with official uBlock Origin. Your normal browser profiles are not touched. The first time, the store page opens so that you can add the official extension to that profile yourself. Those profiles are signed out, so pages may differ from what you see when signed in.',
        cmpUbol: 'Open in Chrome + uBO Lite', cmpFirefox: 'Open in Firefox + uBlock Origin',
        cmpStarted: r => r.firstRun ? 'Started. Add the official extension from the store page that opened, then reload the page.' : 'Started.',
        noteTitle: 'Problem notes',
        noteHelp: 'A place to jot down what went wrong and where, so that it can be looked at later. Notes stay on this device until you export or clear them.',
        noteHost: 'site (hostname)', noteText: 'what happened', noteAdd: 'Add note', noteExport: 'Export notes', noteClear: 'Clear notes',
    },
    'zh-TW': {
        loggerOpen: '開啟記錄器', loggerHelp: 'uBlock Origin 的記錄器：列出分頁的每個請求，以及擋下它的過濾規則、動態規則或開關。只有記錄器開著的時候才會觀察請求。外觀過濾與 scriptlet 不會出現在記錄器裡。',
        uiPopup: '工具列彈出視窗：', uiPopupUbo: 'uBlock Origin 面板（統計、防火牆）', uiPopupLite: 'uBO Lite 面板（只有模式拉條）',
        uiPopupHelp: 'uBlock Origin 面板需要請求統計，因此擴充功能會觀察每個分頁連線到哪些主機（只保存在本次工作階段的記憶體，不會傳送）。uBO Lite 面板則不需要。',
        liteTitle: '過濾模式與 uBO Lite 設定', liteDefaultMode: '預設過濾模式：', liteDashboard: '開啟 uBO Lite 原本的設定頁',
        mode0: '不過濾', mode1: '基本（僅網路規則）', mode2: '最佳（＋指令碼與特定隱藏）', mode3: '完整（＋通用隱藏）',
        liteHelp: '過濾模式決定每個清單在網站上套用到什麼程度；彈出面板可以針對個別網站調整。底層擴充功能的其餘選項（嚴格封鎖、自動重新載入、開發者工具）在 uBO Lite 原本的設定頁。',
        liveTitle: '即時清單：uBlock Origin 的 quick fixes',
        liveQuickFixes: '讓擴充功能自行追蹤官方的「quick fixes」清單（約每 12 小時更新一次）',
        liveUpdate: '立即更新',
        liveHelp: 'quick fixes 是 uBlock Origin 專案更動最頻繁的短清單，用來處理 YouTube 這類網站。內建的那一份只會隨擴充功能的新版本更新。開啟後，擴充功能會自行從 ublockorigin.github.io 下載這份清單、自行轉換，並依清單自己的週期更新；該伺服器會看到您的 IP 位址。這份清單大多是 scriptlet，必須先在 chrome://extensions 本擴充功能的「詳細資料」開啟「允許使用者指令碼」才會生效。內建的那一份仍然同時套用，所以官方已刪除的規則要等到下個版本才會消失。',
        liveOn: l => `已開啟。由其中的網路規則產生 ${l.rules?.total ?? 0} 條瀏覽器規則（scriptlet 與外觀規則不計入此數）` + (l.time?.updated ? `；下載時間 ${new Date(l.time.updated).toLocaleString()}` : '；尚未下載'),
        liveOff: '未開啟。',
        liveUS: on => on ? '「允許使用者指令碼」已開啟。' : '「允許使用者指令碼」未開啟：只有清單中的網路規則會生效。',
        compTitle: '常駐程式與更新',
        compEnabled: '使用常駐程式（系統匣圖示、更新、對照瀏覽器）',
        compAuto: '每天檢查一次是否有新版（會連線到 GitHub；不會自動安裝）',
        compCheck: '立即檢查', compApply: '安裝更新', compRollback: '回到上一個版本',
        compHelp: '常駐程式是本套件內的小型 Windows 程式。Chrome 啟動時由 Chrome 啟動它，Chrome 關閉時它跟著結束。更新會替換本擴充功能在磁碟上的檔案，再重新載入擴充功能；您的設定會保留。沒有常駐程式時其餘功能照常，更新則由您自行替換擴充功能資料夾。',
        connected: h => `已連線。常駐程式 ${h.companionVersion}，套件 ${h.packageVersion ?? '?'}，資料夾：${h.root}`,
        unavailable: e => `常駐程式無法使用${e ? `（${e}）` : ''}。需要的話請執行套件內的 install.cmd。`,
        disabled: '已在此關閉常駐程式。', connecting: '連線中…',
        mismatch: (a, b) => ` 注意：瀏覽器執行的擴充功能是 ${a}，常駐程式資料夾內的是 ${b}。請從常駐程式所在套件的「extension」資料夾載入擴充功能。`,
        upNone: u => `已是最新（${u.current}）；檢查時間 ${new Date(u.checkedAt).toLocaleString()}。`,
        upAvail: u => `有新版 ${u.latest}（目前 ${u.current}）${u.listsDate ? `；清單日期 ${u.listsDate}` : ''}。`,
        upTooOld: '這個更新需要較新的常駐程式：請到 Releases 頁面下載完整套件。',
        upNever: '尚未檢查。', working: '處理中…',
        justUpdated: j => (j.rollback ? `已由 ${j.from} 回到 ${j.to}` : `已由 ${j.from} 更新為 ${j.to}`) + `（${new Date(j.at).toLocaleString()}）。`,
        cmpTitle: '與官方擴充功能對照',
        cmpHelp: '在另一個瀏覽器視窗開啟頁面，使用獨立的拋棄式設定檔（存放在本套件的 data 資料夾）：Google Chrome + 官方 uBO Lite，或 Firefox + 官方 uBlock Origin。不會動到您平常使用的瀏覽器設定檔。第一次使用時會開啟商店頁面，請自行在該設定檔加入官方擴充功能。這些設定檔是未登入狀態，頁面可能與您登入後看到的不同。',
        cmpUbol: '用 Chrome + uBO Lite 開啟', cmpFirefox: '用 Firefox + uBlock Origin 開啟',
        cmpStarted: r => r.firstRun ? '已啟動。請在開啟的商店頁面加入官方擴充功能，再重新整理頁面。' : '已啟動。',
        noteTitle: '問題記錄',
        noteHelp: '隨手記下哪個網站發生了什麼問題，方便日後查看。記錄只保存在這台裝置，直到您匯出或清除。',
        noteHost: '網站（主機名稱）', noteText: '發生了什麼', noteAdd: '新增記錄', noteExport: '匯出記錄', noteClear: '清除記錄',
    },
};
const zh = [ chrome.i18n.getMessage('@@ui_locale'), chrome.i18n.getUILanguage(), navigator.language ].some(l => /^zh/i.test(l ?? '')) || [ '關於', '关于' ].includes(chrome.i18n.getMessage('aboutPageName'));
const T = zh ? STR['zh-TW'] : STR.en;
const $ = id => document.getElementById(id);
for ( const el of document.querySelectorAll('[data-p]') ) { el.textContent = T[el.dataset.p]; }
for ( const el of document.querySelectorAll('[data-p-placeholder]') ) { el.placeholder = T[el.dataset.pPlaceholder]; }
const comp = (name, arg) => chrome.runtime.sendMessage({ what: `hybrid:companion:${name}`, arg });
const NOTES = 'hybrid.notes';

function showState(st) {
    if ( st === undefined || st.error && st.status === undefined ) { return; }
    $('compEnabled').checked = st.settings.enabled;
    $('compAuto').checked = st.settings.autoCheck;
    let text = st.status === 'connected' ? T.connected(st.hello)
        : st.status === 'disabled' ? T.disabled
        : st.status === 'connecting' || st.status === 'idle' ? T.connecting
        : T.unavailable(st.error);
    if ( st.status === 'connected' && st.hello.extensionVersion && st.hello.extensionVersion !== st.extensionVersion ) {
        text += T.mismatch(st.extensionVersion, st.hello.extensionVersion);
    }
    $('compState').textContent = text;
    const on = st.status === 'connected';
    for ( const id of [ 'compCheck', 'compRollback', 'cmpUbol', 'cmpFirefox' ] ) { $(id).disabled = on === false; }
    const u = st.update;
    $('compApply').hidden = (on && u?.available && u.companionTooOld !== true) !== true;
    $('compUpdate').textContent = (u ? (u.available ? (u.companionTooOld ? T.upTooOld : T.upAvail(u)) : T.upNone(u)) : T.upNever)
        + (st.justUpdated ? ` ${T.justUpdated(st.justUpdated)}` : '');
}
const refresh = ( ) => comp('getState').then(showState);
const run = async (statusEl, fn, done) => {
    statusEl.textContent = T.working;
    try {
        const r = await fn();
        if ( r?.error ) { throw new Error(r.error); }
        if ( done ) { statusEl.textContent = done(r); } else { await refresh(); }
    } catch (e) {
        statusEl.textContent = String(e?.message ?? e);
    }
};
$('compEnabled').addEventListener('change', ev => comp('setSettings', { enabled: ev.target.checked }).then(showState));
$('compAuto').addEventListener('change', ev => comp('setSettings', { autoCheck: ev.target.checked }).then(showState));
$('compCheck').addEventListener('click', ( ) => run($('compUpdate'), ( ) => comp('checkUpdate')));
$('compApply').addEventListener('click', ( ) => run($('compUpdate'), ( ) => comp('applyUpdate'), ( ) => T.working));
$('compRollback').addEventListener('click', ( ) => run($('compUpdate'), ( ) => comp('rollback'), ( ) => T.working));
$('cmpUbol').addEventListener('click', ( ) => run($('cmpState'), ( ) => comp('compare', { target: 'ubol', url: $('cmpUrl').value.trim() }), T.cmpStarted));
$('cmpFirefox').addEventListener('click', ( ) => run($('cmpState'), ( ) => comp('compare', { target: 'ubo-firefox', url: $('cmpUrl').value.trim() }), T.cmpStarted));

async function renderNotes() {
    const notes = (await chrome.storage.local.get(NOTES))[NOTES] ?? [];
    $('noteList').replaceChildren(...notes.slice().reverse().map(n => {
        const li = document.createElement('li');
        const time = document.createElement('time');
        time.textContent = new Date(n.at).toLocaleString();
        const host = document.createElement('code');
        host.textContent = n.hostname;
        li.append(time, host, n.text);
        return li;
    }));
}
$('noteAdd').addEventListener('click', async ( ) => {
    const hostname = $('noteHost').value.trim().slice(0, 200);
    const text = $('noteText').value.trim().slice(0, 1000);
    if ( hostname === '' && text === '' ) { return; }
    const notes = (await chrome.storage.local.get(NOTES))[NOTES] ?? [];
    notes.push({ at: new Date().toISOString(), hostname, text, version: chrome.runtime.getManifest().version });
    await chrome.storage.local.set({ [NOTES]: notes.slice(-500) });
    $('noteText').value = '';
    renderNotes();
});
$('noteExport').addEventListener('click', async ( ) => {
    const notes = (await chrome.storage.local.get(NOTES))[NOTES] ?? [];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ JSON.stringify({ kind: 'hybrid-problem-notes', schema: 1, extension: chrome.runtime.getManifest().version, userAgent: navigator.userAgent, notes }, null, 1) ], { type: 'application/json' }));
    a.download = 'hybrid-problem-notes.json';
    a.click();
    URL.revokeObjectURL(a.href);
});
$('noteClear').addEventListener('click', async ( ) => { await chrome.storage.local.remove(NOTES); renderNotes(); });

chrome.runtime.sendMessage({ what: 'hybrid:ui:getPopup' }).then(choice => { if ( choice ) { $('uiPopup').value = choice; } });
$('uiPopup').addEventListener('change', ev => chrome.runtime.sendMessage({ what: 'hybrid:ui:setPopup', arg: ev.target.value }));

chrome.runtime.sendMessage({ what: 'getDefaultFilteringMode' }).then(level => { if ( typeof level === 'number' ) { $('liteDefaultMode').value = String(level); } });
$('liteDefaultMode').addEventListener('change', ev => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level: Number(ev.target.value) }));

// Live list: uBO Lite's own imported-list machinery, pointed at the official quick fixes.
const LIVE_URL = 'https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt';
const lite = msg => chrome.runtime.sendMessage(msg);
async function renderLive() {
    const [ lists, data ] = await Promise.all([ lite({ what: 'getImportedLists' }), lite({ what: 'getOptionsPageData' }) ]);
    const l = (lists ?? []).find(x => x.id === LIVE_URL);
    const on = l?.enabled === true;
    $('liveQuickFixes').checked = on;
    $('liveUpdate').disabled = on === false;
    $('liveState').textContent = (on ? T.liveOn(l) : T.liveOff) + (on ? ` ${T.liveUS(data?.supportsUserScripts === true)}` : '');
}
$('liveQuickFixes').addEventListener('change', async ev => {
    $('liveState').textContent = T.working;
    const data = await lite({ what: 'getOptionsPageData' });
    if ( ev.target.checked ) {
        await lite({ what: 'importFilterList', url: LIVE_URL });
    } else {
        await lite({ what: 'applyRulesets', enabledRulesets: data.enabledRulesets.filter(id => id !== LIVE_URL), toRemove: [ LIVE_URL ] });
    }
    setTimeout(renderLive, 1500);
});
$('liveUpdate').addEventListener('click', async ( ) => {
    $('liveState').textContent = T.working;
    // Forget when the list was last fetched, then let uBO Lite refresh what is due.
    await lite({ what: 'hybrid:live:refresh', url: LIVE_URL });
    setTimeout(renderLive, 4000);
});
renderLive();
setInterval(renderLive, 10000);

// Deep links from the popup: #note=<hostname>, #compare=<url>
const hash = new URLSearchParams(location.hash.slice(1));
if ( hash.has('note') ) { $('noteHost').value = hash.get('note'); $('notes').scrollIntoView(); $('noteText').focus(); }
if ( hash.has('compare') ) { $('cmpUrl').value = hash.get('compare'); $('compare').scrollIntoView(); }
if ( location.hash === '#companion' ) { $('companion').scrollIntoView(); }

refresh();
renderNotes();
setInterval(refresh, 5000);
