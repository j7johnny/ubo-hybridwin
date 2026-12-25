// uBO Hybrid — the self-check section of the Hybrid page. GPL-3.0-or-later.
const STR = {
    en: {
        title: 'Self-check',
        help: 'Checks, inside this browser, what the extension has been granted, what is installed, and whether filtering decides the way uBlock Origin’s engine does for a set of made-up requests. No page is opened and nothing is fetched. A firewall rule and a switch for a site that cannot exist are set, looked for and removed again (in this session’s rules only). The report holds counts and versions, not what you browse or the rules you wrote. It takes a few seconds and a few tens of megabytes for that time.',
        run: 'Run the self-check', export: 'Save the report', working: 'Checking…',
        colCheck: 'Check', colResult: 'Result',
        done: r => `${r.summary.pass} passed, ${r.summary.fail} need attention, ${r.summary.info} for information; took ${(r.tookMs / 1000).toFixed(1)} s.`,
        names: {
            'install': 'Extension and browser',
            'permissions': 'Permissions the extension asks for',
            'site-access': 'Access to all sites',
            'user-scripts': '“Allow User Scripts”',
            'incognito': 'Incognito windows',
            'filtering-mode': 'Default filtering mode',
            'rulesets': 'Filter lists switched on',
            'dynamic-rules': 'Rules made in the browser',
            'content-scripts': 'Scripts registered for pages',
            'my-rules': 'My rules',
            'context-menu': 'Context menu',
            'shortcuts': 'Keyboard shortcuts',
            'browser-settings': 'Browser privacy settings',
            'storage': 'Storage used',
            'companion': 'Companion program',
            'static-filtering': 'Filter lists decide as uBlock Origin’s engine does',
            'firewall-round-trip': 'A firewall rule takes effect and goes away again',
            'switch-round-trip': 'A per-site switch takes effect and goes away again',
        },
        hints: {
            'permissions': 'Open chrome://extensions, find this extension and accept what it asks for; if it was switched off after an update, switch it on again.',
            'site-access': 'chrome://extensions → Details of this extension → Site access → “On all sites”. Without it, filtering works only where you click the toolbar button.',
            'user-scripts': 'chrome://extensions → Details of this extension → switch on “Allow User Scripts”. Without it, scriptlets and cosmetic filters of your own filters, imported lists and the live list do not apply.',
            'filtering-mode': 'The default filtering mode is “No filtering”: nothing is filtered unless a site is given another mode.',
            'rulesets': 'No filter list is switched on: open the Filter lists pane.',
            'dynamic-rules': 'The number of rules made in the browser is close to what the browser allows; some may not be installed.',
            'content-scripts': 'No script is registered for pages although the filtering mode needs them. Reload the extension from chrome://extensions.',
            'context-menu': 'The context menu entries are missing. Switching the context menu off and on again in the Settings pane makes them anew.',
            'browser-settings': 'A browser setting you switched on is not in force: the browser’s policy or another extension decides it.',
            'companion': 'The companion program is not connected, or its folder holds another version than the browser runs. Run install.cmd from the package, and load the extension from the package’s “extension” folder.',
            'static-filtering': 'The browser’s rules stop none of the sample requests the engine stops. Check the filtering mode and the Filter lists pane.',
            'firewall-round-trip': 'A firewall rule was set but the browser did not apply it. Please send the saved report.',
            'switch-round-trip': 'A switch was set but the browser did not apply it. Please send the saved report.',
        },
        differ: n => `${n} of the samples are decided differently; they are listed in the saved report.`,
        yes: 'yes', no: 'no', on: 'on', off: 'off', skipped: 'not checked', worked: 'set, applied, removed',
        modes: [ 'No filtering', 'Basic', 'Optimal', 'Complete' ],
        lines: n => `${n} line${n === 1 ? '' : 's'}`, switchedOn: n => `${n} switched on here`, menuOff: 'switched off in Settings',
        ownRules: 'not checked: your own rules already stop the sample request',
    },
    'zh-TW': {
        title: '自我檢查',
        help: '在這個瀏覽器內檢查：擴充功能取得了哪些權限、裝了哪些東西，以及對一組虛構的請求，過濾結果是否與 uBlock Origin 的引擎一致。不會開啟任何網頁，也不會連線。過程中會為一個不可能存在的網站設定一條防火牆規則與一個開關，確認生效後移除（只動本次工作階段的規則）。報告只有數量與版本，沒有您瀏覽的內容，也沒有您寫的規則。需要幾秒鐘，期間多用幾十 MB 記憶體。',
        run: '執行自我檢查', export: '儲存報告', working: '檢查中…',
        colCheck: '項目', colResult: '結果',
        done: r => `${r.summary.pass} 項通過，${r.summary.fail} 項需要注意，${r.summary.info} 項僅供參考；耗時 ${(r.tookMs / 1000).toFixed(1)} 秒。`,
        names: {
            'install': '擴充功能與瀏覽器',
            'permissions': '擴充功能要求的權限',
            'site-access': '所有網站的存取權',
            'user-scripts': '「允許使用者指令碼」',
            'incognito': '無痕視窗',
            'filtering-mode': '預設過濾模式',
            'rulesets': '已啟用的過濾清單',
            'dynamic-rules': '在瀏覽器內產生的規則',
            'content-scripts': '為網頁註冊的指令碼',
            'my-rules': '我的規則',
            'context-menu': '右鍵選單',
            'shortcuts': '鍵盤快速鍵',
            'browser-settings': '瀏覽器隱私設定',
            'storage': '儲存空間用量',
            'companion': '常駐程式',
            'static-filtering': '過濾清單的判定與 uBlock Origin 引擎一致',
            'firewall-round-trip': '防火牆規則會生效，也能移除',
            'switch-round-trip': '每站開關會生效，也能移除',
        },
        hints: {
            'permissions': '開啟 chrome://extensions，找到本擴充功能並接受它要求的權限；如果更新後被停用，請重新啟用。',
            'site-access': 'chrome://extensions → 本擴充功能的「詳細資料」→「網站存取權」→「在所有網站上」。沒有的話，只有在您按下工具列按鈕的網站才會過濾。',
            'user-scripts': 'chrome://extensions → 本擴充功能的「詳細資料」→ 開啟「允許使用者指令碼」。沒有的話，自訂規則、匯入清單與即時清單裡的 scriptlet 與外觀規則不會生效。',
            'filtering-mode': '預設過濾模式是「不過濾」：除非個別網站另有設定，否則不會過濾。',
            'rulesets': '沒有啟用任何過濾清單：請開啟「過濾規則清單」分頁。',
            'dynamic-rules': '在瀏覽器內產生的規則數量接近瀏覽器的上限，部分規則可能沒有裝上。',
            'content-scripts': '過濾模式需要網頁指令碼，但目前一個都沒有註冊。請到 chrome://extensions 重新載入擴充功能。',
            'context-menu': '右鍵選單項目不存在。到「設定」分頁把右鍵選單關閉再開啟，就會重新建立。',
            'browser-settings': '您開啟的某個瀏覽器設定沒有生效：由瀏覽器的原則或其他擴充功能決定。',
            'companion': '常駐程式沒有連線，或它的資料夾裡的版本與瀏覽器執行的不同。請執行套件內的 install.cmd，並從套件的「extension」資料夾載入擴充功能。',
            'static-filtering': '引擎會擋下的樣本請求，瀏覽器的規則一個都沒擋。請檢查過濾模式與「過濾規則清單」分頁。',
            'firewall-round-trip': '設定了防火牆規則，但瀏覽器沒有套用。請把儲存的報告寄回。',
            'switch-round-trip': '設定了開關，但瀏覽器沒有套用。請把儲存的報告寄回。',
        },
        differ: n => `有 ${n} 個樣本的判定不同；細節在儲存的報告裡。`,
        yes: '是', no: '否', on: '已開啟', off: '未開啟', skipped: '未檢查', worked: '已設定、生效、移除',
        modes: [ '不過濾', '基本', '最佳', '完整' ],
        lines: n => `${n} 行`, switchedOn: n => `在這裡開啟了 ${n} 項`, menuOff: '已在設定中關閉',
        ownRules: '未檢查：您自己的規則已經會擋下樣本請求',
    },
};
const zh = [ chrome.i18n.getMessage('@@ui_locale'), chrome.i18n.getUILanguage(), navigator.language ].some(l => /^zh/i.test(l ?? '')) || [ '關於', '关于' ].includes(chrome.i18n.getMessage('aboutPageName'));
const T = zh ? STR['zh-TW'] : STR.en;
const $ = id => document.getElementById(id);
for ( const el of document.querySelectorAll('[data-s]') ) { el.textContent = T[el.dataset.s]; }

const MARK = { pass: '✓', fail: '✗', info: 'ℹ' };
let last = null;

// A short, readable line for the table; everything is in the saved report.
function brief(check) {
    const d = check.detail ?? {};
    if ( d.error ) { return d.error; }
    if ( d.skipped ) { return check.id.endsWith('round-trip') && d.by ? T.ownRules : T.skipped; }
    switch ( check.id ) {
    case 'install': return `${d.version} (${d.installType})`;
    case 'permissions': return d.missing.length === 0 ? `${d.asked}/${d.asked}` : d.missing.join(', ');
    case 'site-access': return d.allSites ? T.yes : T.no;
    case 'user-scripts': return d.available ? T.on : T.off;
    case 'incognito': return d.allowed ? T.yes : T.no;
    case 'filtering-mode': return T.modes[d.default] ?? String(d.default);
    case 'rulesets': return `${d.enabled}/${d.of}`;
    case 'dynamic-rules': return `${d.total}/${d.limit}`;
    case 'content-scripts': return String(d.registered);
    case 'my-rules': return T.lines(d.savedLines);
    case 'context-menu': return d.enabledInSettings === false ? T.menuOff : d.present ? T.yes : T.no;
    case 'shortcuts': return `${d.assigned.length}/${d.commands}`;
    case 'browser-settings': return T.switchedOn(d.asked.length);
    case 'storage': return `${(d.localBytes / 1048576).toFixed(1)} MB`;
    case 'companion': return [ d.status, d.companionVersion, d.packageVersion ].filter(Boolean).join(' · ');
    case 'static-filtering': return `${d.agree}/${d.samples}` + (d.differ.length !== 0 ? ` — ${T.differ(d.differ.length)}` : '');
    case 'firewall-round-trip':
    case 'switch-round-trip': return check.state === 'pass' ? T.worked : T.no;
    default: return '—';
    }
}

function show(report) {
    $('scRows').replaceChildren(...report.checks.map(c => {
        const tr = document.createElement('tr');
        tr.className = `sc-${c.state}`;
        tr.dataset.check = c.id;
        const mark = document.createElement('td');
        mark.textContent = MARK[c.state] ?? '';
        const name = document.createElement('td');
        name.textContent = T.names[c.id] ?? c.id;
        const result = document.createElement('td');
        result.textContent = brief(c);
        if ( c.state === 'fail' && T.hints[c.id] ) {
            const hint = document.createElement('div');
            hint.className = 'sc-hint';
            hint.textContent = T.hints[c.id];
            result.append(hint);
        }
        tr.append(mark, name, result);
        return tr;
    }));
    $('scTable').hidden = false;
    $('scState').textContent = T.done(report);
    $('scExport').disabled = false;
}

$('scRun').addEventListener('click', async ( ) => {
    $('scRun').disabled = true;
    $('scState').textContent = T.working;
    try {
        const report = await chrome.runtime.sendMessage({ what: 'hybrid:selfcheck:run' });
        if ( report?.error || Array.isArray(report?.checks) === false ) { throw new Error(report?.error ?? 'no answer'); }
        last = report;
        show(report);
    } catch (e) {
        $('scState').textContent = String(e?.message ?? e);
    }
    $('scRun').disabled = false;
});
$('scExport').addEventListener('click', ( ) => {
    if ( last === null ) { return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ JSON.stringify(last, null, 1) ], { type: 'application/json' }));
    a.download = `hybrid-selfcheck-${last.extension.version}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
});
if ( location.hash === '#selfcheck' ) { $('selfcheck').scrollIntoView(); }
