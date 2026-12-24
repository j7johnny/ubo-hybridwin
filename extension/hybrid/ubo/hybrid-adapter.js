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
    const zh = chrome.i18n.getUILanguage().startsWith('zh');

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
            data.userFilters = await lite({ what: 'getSandboxFilters' }) ?? '';
            data.selectedFilterLists = (await lite({ what: 'getOptionsPageData' }))?.enabledRulesets ?? [];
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
                await lite({ what: 'setSandboxFilters', text: data.userFilters });
                report.userFilterLines = data.userFilters.split('\n').filter(l => l.trim() !== '' && l.trim().startsWith('!') === false).length;
            }
            if ( Array.isArray(data.selectedFilterLists) ) {
                const lists = await matchLists(data.selectedFilterLists);
                if ( lists.matched.length !== 0 ) { await lite({ what: 'applyRulesets', enabledRulesets: lists.matched }); }
                report.lists = lists.matched.length;
                report.listsNotAvailable = lists.unmatched;
            }
            window.alert(zh
                ? `已還原：動態規則 ${report.rules} 條、開關 ${report.switches} 個、信任的網站 ${report.trusted} 個、自訂過濾規則 ${report.userFilterLines ?? 0} 行、清單 ${report.lists ?? 0} 個。\n` +
                  `未能還原：${report.unsupportedRules} 條不支援的規則、${report.trustedSkipped} 個非主機名稱的信任項目` + (report.listsNotAvailable?.length ? `、清單 ${report.listsNotAvailable.join(' ')}` : '') + '。'
                : `Restored: ${report.rules} dynamic rules, ${report.switches} switches, ${report.trusted} trusted sites, ${report.userFilterLines ?? 0} lines of user filters, ${report.lists ?? 0} lists.\n` +
                  `Not restored: ${report.unsupportedRules} unsupported rules, ${report.trustedSkipped} trusted-site entries that are not hostnames` + (report.listsNotAvailable?.length ? `, lists ${report.listsNotAvailable.join(' ')}` : '') + '.');
            location.reload();
        },
        async resetUserData() {
            await own({ what: 'resetData' });
            await lite({ what: 'setSandboxFilters', text: '' });
            location.reload();
        },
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
            const fn = channel === 'dashboard' ? handlers[msg?.what] : undefined;
            return typeof fn === 'function' ? fn(msg) : undefined;
        },
        lite, own, matchLists,
    };
})();
