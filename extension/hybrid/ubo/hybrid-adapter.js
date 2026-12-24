/*
    uBO Hybrid — page-side adapter for the uBlock Origin dashboard panes.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Some of what the dashboard manages belongs to uBO Lite's own code
    (enabled rulesets, imported lists, user filters, the toolbar badge).
    For those, this adapter translates the pane's message into uBO Lite's own
    messages, so that uBO Lite's full handling runs. Everything else goes to
    hybrid/dashboard-sw.js.
*/
'use strict';

self.hybridAdapter = (( ) => {
    const lite = msg => chrome.runtime.sendMessage(msg);
    const own = msg => chrome.runtime.sendMessage({ what: 'hybrid:uboPage', channel: 'dashboard', msg });
    const zh = [ chrome.i18n.getMessage('@@ui_locale'), chrome.i18n.getUILanguage(), navigator.language ].some(l => /^zh/i.test(l ?? '')) || [ '關於', '关于' ].includes(chrome.i18n.getMessage('aboutPageName'));

    // The user's own filters. The text is uBO Lite's "sandbox" of user filters,
    // which it compiles itself: network filters become declarative rules,
    // cosmetic filters and scriptlets become user scripts (those need the
    // browser's "Allow User Scripts" switch for this extension). A copy is kept
    // here so that switching the filters off does not lose them; everything
    // that reads or writes them goes through these two functions.
    const KEY_UF = 'hybrid.userFilters';
    const readUF = async ( ) => {
        const stored = (await chrome.storage.local.get(KEY_UF))[KEY_UF];
        if ( stored ) { return stored; }
        return { text: await lite({ what: 'getSandboxFilters' }) ?? '', enabled: true };
    };
    const writeUF = async uf => {
        await chrome.storage.local.set({ [KEY_UF]: uf });
        await lite({ what: 'setSandboxFilters', text: uf.enabled ? uf.text : '' });
    };

    const handlers = {
        // ---- Settings ---------------------------------------------------------
        async userSettings(msg) {
            if ( msg.name === 'showIconBadge' && msg.value !== undefined ) {
                await lite({ what: 'setShowBlockedCount', state: msg.value === true });
                return;
            }
            const r = await own(msg);
            if ( r instanceof Object ) { r.showIconBadge = (await lite({ what: 'getOptionsPageData' }))?.showBlockedCount === true; }
            return r;
        },
        async backupUserData() {
            const data = await own({ what: 'backupData' });
            const uf = await readUF();
            data.userFilters = uf.text;
            data.selectedFilterLists = (await lite({ what: 'getOptionsPageData' }))?.enabledRulesets ?? [];
            data.hybrid.userFiltersEnabled = uf.enabled;
            // Cosmetic filters made with the element picker: [ hostname, [ selectors ] ] pairs.
            data.hybrid.pickerFilters = await lite({ what: 'getAllCustomFilters' }) ?? [];
            const d = new Date();
            const pad = n => String(n).padStart(2, '0');
            const filename = `hybrid-blocker-backup_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.txt`;
            vAPI.download({ url: `data:text/plain;charset=utf-8,${encodeURIComponent(JSON.stringify(data, null, '  '))}`, filename });
            return own({ what: 'backupDone', filename });
        },
        async restoreUserData(msg) {
            const data = msg.userData ?? {};
            const report = await own({ what: 'restoreData', userData: data, file: msg.file });
            if ( typeof data.userFilters === 'string' ) {
                await writeUF({ text: data.userFilters, enabled: data.hybrid?.userFiltersEnabled !== false });
                report.userFilterLines = data.userFilters.split('\n').filter(l => l.trim() !== '' && l.trim().startsWith('!') === false).length;
            }
            const picker = Array.isArray(data.hybrid?.pickerFilters) ? data.hybrid.pickerFilters.filter(e => Array.isArray(e) && typeof e[0] === 'string' && Array.isArray(e[1]) && e[1].every(x => typeof x === 'string')) : [];
            if ( picker.length !== 0 ) { await lite({ what: 'addManyCustomFilters', entries: picker }); }
            if ( Array.isArray(data.selectedFilterLists) ) {
                const lists = await matchLists(data.selectedFilterLists);
                if ( lists.matched.length !== 0 ) { await lite({ what: 'applyRulesets', enabledRulesets: lists.matched }); }
                report.lists = lists.matched.length;
                report.listsNotAvailable = lists.unmatched;
            }
            window.alert(zh
                ? `已還原：動態規則 ${report.rules} 條、開關 ${report.switches} 個、信任的網站 ${report.trusted} 個、自訂過濾規則 ${report.userFilterLines ?? 0} 行、清單 ${report.lists ?? 0} 個。\n` +
                  `未能還原：${report.unsupportedRules} 條不支援的規則、${report.trustedSkipped} 個非主機名稱的信任項目` + (report.listsNotAvailable?.length ? `、清單 ${report.listsNotAvailable.join(' ')}` : '') + '。' +
                  (report.browserSettingsLeft?.length ? '\n備份中的「停用預先擷取」／「停用超連結稽核」沒有套用：這兩項會更動瀏覽器的設定，需要的話請在設定頁自行開啟。' : '')
                : `Restored: ${report.rules} dynamic rules, ${report.switches} switches, ${report.trusted} trusted sites, ${report.userFilterLines ?? 0} lines of user filters, ${report.lists ?? 0} lists.\n` +
                  `Not restored: ${report.unsupportedRules} unsupported rules, ${report.trustedSkipped} trusted-site entries that are not hostnames` + (report.listsNotAvailable?.length ? `, lists ${report.listsNotAvailable.join(' ')}` : '') + '.' +
                  (report.browserSettingsLeft?.length ? '\n“Disable pre-fetching” / “Disable hyperlink auditing” from the backup were not applied: they change settings of the browser. Switch them on in the Settings pane if you want them.' : ''));
            location.reload();
        },
        // Back to how the extension is when first installed: rules, switches,
        // trusted sites and per-site modes, settings, user filters, filters made
        // with the picker, imported lists, and the selection of built-in lists.
        async resetUserData() {
            await own({ what: 'resetData' });
            await chrome.storage.local.remove(KEY_UF);
            await lite({ what: 'setSandboxFilters', text: '' });
            for ( const [ hostname ] of (await lite({ what: 'getAllCustomFilters' })) ?? [] ) {
                await lite({ what: 'removeAllCustomFilters', hostname });
            }
            const [ defaults, imported ] = await Promise.all([ lite({ what: 'getDefaultConfig' }), lite({ what: 'getImportedLists' }) ]);
            const toRemove = (imported ?? []).map(l => l.id);
            if ( Array.isArray(defaults?.rulesets) ) {
                await lite({ what: 'applyRulesets', enabledRulesets: defaults.rulesets, ...(toRemove.length ? { toRemove } : {}) });
            }
            location.reload();
        },
    };

    // ---- My filters --------------------------------------------------------
    Object.assign(handlers, {
        async createUserFilter(msg) {
            const filters = String(msg.filters ?? '').trim();
            if ( filters === '' ) { return; }
            const uf = await readUF();
            let comment = '';
            if ( msg.autoComment ) {
                let origin = '';
                try { origin = new URL(msg.docURL).origin; } catch { /* no page address */ }
                comment = `! ${new Date().toISOString().slice(0, 10)} ${origin}`.trimEnd() + '\n';
            }
            const before = uf.text.trimEnd();
            await writeUF({ text: `${before}${before !== '' ? '\n\n' : ''}${comment}${filters}\n`, enabled: uf.enabled });
        },
        async readUserFilters() {
            const uf = await readUF();
            return { content: uf.text, enabled: uf.enabled, trusted: true };
        },
        async writeUserFilters(msg) {
            await writeUF({ text: String(msg.content ?? ''), enabled: msg.enabled !== false });
            return { content: String(msg.content ?? ''), enabled: msg.enabled !== false, trusted: true };
        },
        async reloadAllFilters() {},
        async getTrustedTokens() { return []; },
        async getAutoCompleteDetails(msg) {
            const out = {};
            if ( (msg.hintUpdateToken || 0) === 0 ) {
                out.redirectResources = [];
                out.preparseDirectiveEnv = [ 'ext_ublock', 'env_chromium', 'env_mv3', 'cap_user_stylesheet', 'native_css_has' ];
                out.preparseDirectiveHints = [];
            }
            if ( msg.hintUpdateToken !== 1 ) {
                const tabs = await chrome.tabs.query({});
                out.originHints = [ ...new Set(tabs.map(t => { try { const u = new URL(t.url); return /^https?:$/.test(u.protocol) ? u.hostname : ''; } catch { return ''; } }).filter(Boolean)) ];
                out.hintUpdateToken = 1;
            }
            return out;
        },
    });

    // ---- Filter lists ---------------------------------------------------------
    // Stock lists are the rulesets built into this package; they change when
    // the extension is updated. Imported lists are fetched and compiled by
    // uBO Lite itself and update on their own schedule.
    const GROUPS = { default: 'default', ads: 'ads', privacy: 'privacy', malware: 'malware', annoyances: 'annoyances', regions: 'regions' };
    let buildTime;
    const builtAt = async ( ) => {
        if ( buildTime !== undefined ) { return buildTime; }
        try {
            const info = await (await fetch(chrome.runtime.getURL('hybrid-build.json'))).json();
            const m = /lists-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(info.listsTag ?? '');
            buildTime = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : 0;
        } catch { buildTime = 0; }
        return buildTime;
    };
    const announce = what => { try { const c = new BroadcastChannel('uBO'); c.postMessage({ what }); c.close(); } catch { /* not essential */ } };
    Object.assign(handlers, {
        async getLists() {
            const [ data, imported, uf, written, comp ] = await Promise.all([
                lite({ what: 'getOptionsPageData' }), lite({ what: 'getImportedLists' }), readUF(), builtAt(),
                chrome.runtime.sendMessage({ what: 'hybrid:companion:getState' }).catch(( ) => undefined),
            ]);
            const enabled = new Set(data.enabledRulesets);
            const available = {}, cache = {};
            const ufLines = uf.text.split('\n').filter(l => l.trim() !== '' && l.trim().startsWith('!') === false).length;
            available['user-filters'] = { title: chrome.i18n.getMessage('1pPageName') || 'My filters', group: 'user', off: uf.enabled === false, content: 'filters', entryCount: ufLines, entryUsedCount: ufLines };
            let net = 0, cosmetic = 0;
            for ( const d of data.rulesetDetails ) {
                if ( d.group === 'imported' ) { continue; }
                const on = enabled.has(d.id);
                available[d.id] = {
                    title: d.name, group: GROUPS[d.group] ?? 'multipurpose', content: 'filters', off: on === false,
                    ...(d.parent ? { parent: d.parent } : {}), ...(d.lang ? { lang: d.lang } : {}), ...(d.tags ? { tags: d.tags } : {}),
                    supportURL: d.homeURL ?? '', isDefault: d.enabled === true,
                    entryCount: d.filters?.total ?? 0, entryUsedCount: d.filters?.accepted ?? 0,
                };
                cache[d.id] = { writeTime: written, cached: true, obsolete: false };
                if ( on ) { net += d.rules?.total ?? 0; cosmetic += (d.css?.generic ?? 0) + (d.css?.specific ?? 0); }
            }
            for ( const l of imported ?? [] ) {
                available[l.id] = {
                    title: l.name && l.name !== l.id ? l.name : l.id, group: 'custom', external: true, content: 'filters', off: l.enabled !== true,
                    supportURL: l.homeURL ?? '', entryCount: l.filters?.total ?? 0, entryUsedCount: l.filters?.accepted ?? 0,
                };
                cache[l.id] = { writeTime: l.time?.updated || 0, cached: (l.time?.updated ?? 0) !== 0, obsolete: false, remoteURL: l.id };
                if ( l.enabled ) { net += l.rules?.total ?? 0; }
            }
            return {
                autoUpdate: comp?.settings?.autoCheck !== false,
                available, cache, current: structuredClone(available),
                cosmeticFilterCount: cosmetic, netFilterCount: net,
                ignoreGenericCosmeticFilters: data.defaultFilteringMode < 3,
                parseCosmeticFilters: true, suspendUntilListsAreLoaded: false,
                isUpdating: false, userFiltersPath: 'user-filters',
            };
        },
        async applyFilterListSelection(msg) {
            const data = await lite({ what: 'getOptionsPageData' });
            const stock = new Set(data.rulesetDetails.filter(d => d.group !== 'imported').map(d => d.id));
            const toSelect = new Set(msg.toSelect ?? []);
            const uf = await readUF();
            const wantUF = toSelect.has('user-filters');
            if ( wantUF !== uf.enabled ) { await writeUF({ ...uf, enabled: wantUF }); }
            for ( const line of String(msg.toImport ?? '').split('\n') ) {
                const url = line.trim();
                if ( /^https:\/\/\S+$/.test(url) === false ) { continue; }
                await lite({ what: 'importFilterList', url });
                toSelect.add(url);
            }
            const imported = new Set(((await lite({ what: 'getImportedLists' })) ?? []).map(l => l.id));
            const toRemove = (msg.toRemove ?? []).filter(k => imported.has(k));
            const enabledRulesets = [ ...toSelect ].filter(k => (stock.has(k) || imported.has(k)) && toRemove.includes(k) === false);
            await lite({ what: 'applyRulesets', enabledRulesets, ...(toRemove.length ? { toRemove } : {}) });
            announce('staticFilteringDataChanged');
        },
        async listsUpdateNow() { return handlers.updateNow(); },
        // Imported lists are refreshed now; stock lists come with a new version
        // of the extension, so the companion is asked whether there is one.
        async updateNow() {
            await lite({ what: 'updateImportedLists' }).catch(( ) => {});
            const update = await chrome.runtime.sendMessage({ what: 'hybrid:companion:checkUpdate' }).catch(( ) => undefined);
            announce('assetsUpdated');
            announce('staticFilteringDataChanged');
            if ( update?.available ) {
                window.alert(zh ? `內建清單隨擴充功能更新。有新版 ${update.latest} 可安裝（Hybrid 分頁 →「安裝更新」）。` : `Built-in lists are updated with the extension. Version ${update.latest} is available (Hybrid tab → “Install the update”).`);
            }
        },
    });
    const settingsBefore = handlers.userSettings;
    handlers.userSettings = async msg => {
        if ( msg.name === 'autoUpdate' && msg.value !== undefined ) {
            await chrome.runtime.sendMessage({ what: 'hybrid:companion:setSettings', arg: { autoCheck: msg.value === true } });
            return;
        }
        if ( msg.name === 'ignoreGenericCosmeticFilters' && msg.value !== undefined ) {
            // The pane sends this with every "Apply changes". Only a real change of
            // the box counts, or a default mode below Optimal would be raised.
            const mode = (await lite({ what: 'getOptionsPageData' }))?.defaultFilteringMode;
            if ( (mode < 3) !== (msg.value === true) ) { await lite({ what: 'setDefaultFilteringMode', level: msg.value ? 2 : 3 }); }
            return;
        }
        if ( msg.name === 'parseCosmeticFilters' || msg.name === 'suspendUntilListsAreLoaded' ) { return; }
        return settingsBefore(msg);
    };

    // uBlock Origin's list names -> ruleset ids of this build.
    const LIST_ALIASES = {
        'plowe-0': 'pgl', 'urlhaus-1': 'urlhaus-full', 'ublock-privacy': 'ublock-filters', 'ublock-unbreak': 'ublock-filters',
        'ublock-quick-fixes': 'ublock-filters', 'ublock-abuse': 'ublock-badware', 'curben-phishing': 'openphish-domains',
        'fanboy-cookiemonster': 'annoyances-cookies', 'ublock-cookies-easylist': 'annoyances-cookies', 'adguard-cookies': 'annoyances-cookies', 'ublock-cookies-adguard': 'annoyances-cookies',
        'fanboy-social': 'annoyances-social', 'adguard-social': 'annoyances-social', 'easylist-chat': 'annoyances-widgets', 'adguard-widgets': 'annoyances-widgets',
        'easylist-newsletters': 'annoyances-overlays', 'easylist-notifications': 'annoyances-notifications', 'easylist-annoyances': 'annoyances-others',
        'adguard-popup-overlays': 'annoyances-overlays', 'adguard-other-annoyances': 'annoyances-others', 'ublock-annoyances': 'annoyances-others',
        'adguard-mobile-app-banners': 'annoyances-widgets', 'adguard-spyware-url': 'adguard-spyware-url', 'block-lan': 'block-lan', 'dpollock-0': 'dpollock-0',
    };
    async function matchLists(names) {
        const data = await lite({ what: 'getOptionsPageData' });
        const known = new Set((data?.rulesetDetails ?? []).map(d => d.id));
        const matched = new Set(), unmatched = [];
        for ( const name of names ) {
            if ( typeof name !== 'string' || name === 'user-filters' ) { continue; }
            const id = known.has(name) ? name : known.has(name.toLowerCase()) ? name.toLowerCase() : LIST_ALIASES[name.toLowerCase()];
            if ( id !== undefined && known.has(id) ) { matched.add(id); } else { unmatched.push(name); }
        }
        return { matched: [ ...matched ], unmatched };
    }

    return {
        handlers,
        // Returns a promise when the adapter takes the message, undefined otherwise.
        handle(channel, msg) {
            // The logger's "create static filter": added to the user's own filters.
            if ( channel === 'loggerUI' ) { return msg?.what === 'createUserFilter' ? handlers.createUserFilter(msg) : undefined; }
            const fn = channel === 'dashboard' ? handlers[msg?.what] : undefined;
            return typeof fn === 'function' ? fn(msg) : undefined;
        },
        lite, own, matchLists,
    };
})();
