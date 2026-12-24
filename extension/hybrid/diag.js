// uBO Hybrid diagnostics page. GPL-3.0-or-later.
const STR = {
    en: {
        title: 'Hybrid Blocker settings',
        diagTitle: 'Diagnostics — Shadow Engine',
        dynTitle: 'My rules (dynamic filtering)',
        dynHelp: 'uBlock Origin dynamic filtering rules, one per line: source destination type action. Example: “* * 3p-script block”, “example.com * 3p-script noop”. Types: * 3p 3p-script 3p-frame 1p-script image inline-script. Actions: block allow noop. Not supported here: switches (no-scripting: …) and URL rules. These are the saved (permanent) rules; the popup’s firewall pane edits temporary rules until you press its padlock.',
        dynSave: 'Apply rules',
        dynState: r => `${r.installedRules} browser rules active` + (r.accepted !== undefined ? `; ${r.accepted} lines accepted` : '') + (r.rejected?.length ? `; ${r.rejected.length} invalid: ${r.rejected.slice(0, 3).join(' | ')}` : '') + (r.unsupported?.length ? `; ${r.unsupported.length} unsupported: ${r.unsupported.slice(0, 3).map(u => u.line).join(' | ')}` : ''),
        intro: 'When enabled, the full uBlock Origin network filtering engine runs alongside the browser’s declarative rules and records, for each request, what the full engine would decide and what actually happened. It only observes. The log lives in memory for this browser session and is never sent anywhere.',
        privacyLink: 'What is recorded and where it is kept',
        entity: 'Apply filters restricted to entity domains (domain=name.*) — not possible in uBO Lite',
        entityState: s => `${s.installedRules} rules active for ${s.installedSites.length} visited sites; ${s.names} names known`,
        enable: 'Enable diagnostics', fullUrls: 'Keep query strings in logged URLs',
        clear: 'Clear log', export: 'Export full log (contains the pages you visited)',
        summary: 'Export summary for sharing',
        summaryHelp: 'The summary holds totals and the filters or rules behind each disagreement, with the hostnames the requests went to. It does not list the pages you visited. Filters written for one specific site do name that site, so read the file before sharing it.', show: 'Show: ', all: 'all',
        colTime: 'Time', colClass: 'Result', colType: 'Type', colUrl: 'URL', colPage: 'Page',
        colShadow: 'Full engine', colActual: 'Actual',
        engineOff: 'Diagnostics are off. No request is being observed.',
        engineLoading: 'Engine is loading…',
        engineReady: (i, m) => `Engine ready: ${i.filterCount.toLocaleString()} filters from ${i.rulesets.length} rulesets, loaded from ${i.source} in ${i.initMs} ms. ${m.count.toLocaleString()} requests evaluated${m.avgMicroseconds === null ? '' : `, ${m.avgMicroseconds} µs each on average`}.`,
        engineError: e => `Engine failed to load: ${e}`,
        none: 'no match', block: 'block', allow: 'allow (exception)',
    },
    'zh-TW': {
        title: 'Hybrid Blocker 設定',
        diagTitle: '診斷 — Shadow Engine',
        dynTitle: '我的規則（動態過濾）',
        dynHelp: 'uBlock Origin 的動態過濾規則，每行一條：來源 目的地 類型 動作。例如「* * 3p-script block」「example.com * 3p-script noop」。類型：* 3p 3p-script 3p-frame 1p-script image inline-script。動作：block allow noop。這裡不支援：開關（no-scripting: 等）與網址規則。這裡是已儲存（永久）的規則；彈出視窗的防火牆面板改的是暫時規則，按下鎖頭才會存到這裡。',
        dynSave: '套用規則',
        dynState: r => `瀏覽器規則 ${r.installedRules} 條生效中` + (r.accepted !== undefined ? `；接受 ${r.accepted} 行` : '') + (r.rejected?.length ? `；${r.rejected.length} 行無效：${r.rejected.slice(0, 3).join(' | ')}` : '') + (r.unsupported?.length ? `；${r.unsupported.length} 行不支援：${r.unsupported.slice(0, 3).map(u => u.line).join(' | ')}` : ''),
        intro: '啟用後，完整版 uBlock Origin 的網路過濾引擎會與瀏覽器的宣告式規則並行，逐一記錄每個請求「完整引擎會怎麼判定」以及「實際發生了什麼」。它只觀察，不會攔截或修改任何請求。記錄只存在於本次瀏覽器工作階段的記憶體中，不會傳送到任何地方。',
        privacyLink: '記錄了什麼、保存在哪裡',
        entity: '套用限定於實體網域的規則（domain=name.*）— uBO Lite 無法做到',
        entityState: s => `已為 ${s.installedSites.length} 個造訪過的網站啟用 ${s.installedRules} 條規則；共 ${s.names} 個名稱`,
        enable: '啟用診斷', fullUrls: '在記錄的網址中保留查詢字串',
        clear: '清除記錄', export: '匯出完整記錄（含您造訪的頁面）',
        summary: '匯出可分享的摘要',
        summaryHelp: '摘要只有統計數字，以及造成每個差異的規則與請求送往的主機名稱，不列出您造訪的頁面。但專為單一網站撰寫的規則本身會帶有該網站名稱，分享前請先看過檔案內容。', show: '顯示：', all: '全部',
        colTime: '時間', colClass: '結果', colType: '類型', colUrl: '網址', colPage: '頁面',
        colShadow: '完整引擎', colActual: '實際',
        engineOff: '診斷已關閉，目前沒有觀察任何請求。',
        engineLoading: '引擎載入中…',
        engineReady: (i, m) => `引擎就緒：${i.filterCount.toLocaleString()} 條規則，來自 ${i.rulesets.length} 個 ruleset，由 ${i.source} 載入，耗時 ${i.initMs} ms。已評估 ${m.count.toLocaleString()} 個請求${m.avgMicroseconds === null ? '' : `，平均每個 ${m.avgMicroseconds} µs`}。`,
        engineError: e => `引擎載入失敗：${e}`,
        none: '無符合', block: '阻擋', allow: '放行（例外規則）',
    },
};
const lang = navigator.language.startsWith('zh') ? 'zh-TW' : 'en';
const T = STR[lang];
document.documentElement.lang = lang;
for ( const el of document.querySelectorAll('[data-t]') ) { if ( typeof T[el.dataset.t] === 'string' ) { el.textContent = T[el.dataset.t]; } }
document.title = `Hybrid Blocker — ${T.title}`;

const $ = id => document.getElementById(id);
const call = (name, arg) => chrome.runtime.sendMessage({ what: `hybrid:diag:${name}`, arg });
const CLASSES = [ 'dnr-missed', 'dnr-extra', 'agree-block', 'agree-allow', 'user-rule', 'exempt', 'unknown' ];
const shadowText = v => v === 1 ? T.block : v === 2 ? T.allow : v === 0 ? T.none : '?';

function cell(tr, text) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.append(td);
    return td;
}

async function render() {
    const ent = await chrome.runtime.sendMessage({ what: 'hybrid:entity:getState' });
    if ( ent && ent.error === undefined ) {
        $('entity').checked = ent.enabled;
        $('entityState').textContent = ent.enabled ? T.entityState(ent) : '';
    }
    const st = await call('getState');
    if ( st === undefined || st.error ) { return; }
    $('enabled').checked = st.enabled;
    $('fullUrls').checked = st.fullUrls;
    $('engine').textContent =
        st.enabled === false ? T.engineOff :
        st.engine.error ? T.engineError(st.engine.error) :
        st.engine.ready ? T.engineReady(st.engine, st.match) : T.engineLoading;
    const box = $('counters');
    box.replaceChildren(...CLASSES.map(c => {
        const d = document.createElement('div');
        const b = document.createElement('b');
        b.textContent = (st.counters[c] ?? 0).toLocaleString();
        d.append(b, c);
        return d;
    }));
    const log = await call('getLog', { limit: 500, cls: $('cls').value || undefined });
    const rows = (log ?? []).reverse().map(e => {
        const tr = document.createElement('tr');
        tr.className = e.cls;
        cell(tr, new Date(e.t).toLocaleTimeString());
        cell(tr, e.cls);
        cell(tr, e.type);
        cell(tr, e.url);
        cell(tr, e.top ?? '');
        const s = cell(tr, shadowText(e.shadow));
        if ( e.filter ) { const c = document.createElement('code'); c.textContent = ` ${e.filter}`; s.append(c); }
        cell(tr, e.actual + (e.dnr ? ` (${e.dnr.rulesetId}#${e.dnr.ruleId})` : ''));
        return tr;
    });
    $('rows').replaceChildren(...rows);
}

$('entity').addEventListener('change', async ev => { await chrome.runtime.sendMessage({ what: 'hybrid:entity:setEnabled', arg: ev.target.checked }); render(); });
$('enabled').addEventListener('change', async ev => { await call('setEnabled', ev.target.checked); render(); });
$('fullUrls').addEventListener('change', async ev => { await call('setFullUrls', ev.target.checked); render(); });
$('clear').addEventListener('click', async ( ) => { await call('clear'); render(); });
$('cls').addEventListener('change', render);
const download = (data, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ JSON.stringify(data, null, 1) ], { type: 'application/json' }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
};
$('summary').addEventListener('click', async ( ) => { download(await call('getSummary'), 'hybrid-diagnostics-summary.json'); });
$('export').addEventListener('click', async ( ) => {
    const data = { state: await call('getState'), log: await call('getLog', { limit: 2000 }) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ JSON.stringify(data, null, 1) ], { type: 'application/json' }));
    a.download = 'hybrid-diagnostics.json';
    a.click();
    URL.revokeObjectURL(a.href);
});

const dyn = (name, arg) => chrome.runtime.sendMessage({ what: `hybrid:dyn:${name}`, arg });
dyn('getState').then(st => {
    if ( st === undefined || st.error ) { return; }
    $('dynText').value = st.text;
    $('dynState').textContent = T.dynState(st);
});
$('dynSave').addEventListener('click', async ( ) => {
    const r = await dyn('setRules', $('dynText').value);
    $('dynState').textContent = r?.error ? r.error : T.dynState(r);
});

render();
setInterval(render, 2000);
