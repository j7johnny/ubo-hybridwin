/*
    uBO Hybrid — background side of uBlock Origin's logger page.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    The page (hybrid/ubo/logger-ui.html) is upstream's, unmodified. It polls for
    entries on the 'loggerUI' channel; this module answers in upstream's shape.

    What an entry can say here:
      - every request a tab makes, with what happened to it (the browser's own
        report: completed, blocked by an extension, redirected);
      - for a request stopped by one of the per-site switches or by a dynamic
        filtering rule: that rule, as uBlock Origin's own objects word it;
      - for a request stopped (or excepted) by a filter list: the filter text
        that uBlock Origin's filtering engine matches for the same request
        (the Shadow Engine of diag-sw.js). The browser enforces compiled rules
        and does not say which filter a rule came from; when the engine has no
        matching filter, the entry names the browser rule instead.
    Not available: cosmetic filters, scriptlets, the DOM inspector, URL rules,
    temporary exception filters.

    Requests are observed only while a logger page is open and polling; the
    entries live in memory until it has read them.
*/

import { listsFromNetFilter, setLoggerSink } from './diag-sw.js';
import { domainOf, hostnameOf, loadPSL } from './pagestore-sw.js';
import { dynStore } from './dynrules-sw.js';
import { getUboSettings } from './settings-sw.js';
import { SWITCH_ID_BASE, SWITCH_ID_END, switchFromRuleId } from './switches.js';
import { MODE_NONE } from '../js/mode-manager.js';

const MAX_BUFFER = 20000;
const OBSOLETE_AFTER = 30 * 1000;      // as upstream: no reader for this long, stop logging
const DYNAMIC_ID_MIN = 6000000;
const DYNAMIC_ID_MAX = 6999999;

let ownerId;
let buffer = [];
let lastRead = 0;
let janitor = null;
let sets = null;                // upstream objects for the session rules, for wording entries
let setsStamp = 0;
let received = 0;              // entries since the service worker started (for tests)

async function refreshSets() {
    setsStamp = Date.now();
    try { sets = (await dynStore.sets()).session; } catch { sets = null; }
}
dynStore.onPlanChanged?.(( ) => { if ( ownerId !== undefined ) { refreshSets(); } });

function filterOf(entry, top, hostname, mode) {
    if ( mode === MODE_NONE ) { return; }                      // trusted site: nothing is applied
    const stopped = entry.actual === 'blocked' || entry.actual === 'redirected';
    const rule = entry.dnr;
    const own = rule !== null && (rule.rulesetId === '_dynamic' || rule.rulesetId === '_session');
    if ( stopped && own && rule.ruleId >= SWITCH_ID_BASE && rule.ruleId <= SWITCH_ID_END ) {
        const name = switchFromRuleId(rule.ruleId);
        if ( sets !== null && sets.switches.evaluateZ(name, top) ) { return sets.switches.toLogData(); }
        return { source: 'switch', result: 1, raw: `${name}: ${top} true` };
    }
    if ( sets !== null && top !== '' && entry.type !== 'main_frame' ) {
        const r = sets.firewall.evaluateCellZY(top, hostname, entry.type);
        if ( (r === 1 && stopped) || (r === 2 && stopped === false && own && rule.ruleId >= DYNAMIC_ID_MIN && rule.ruleId <= DYNAMIC_ID_MAX) ) {
            const data = sets.firewall.toLogData();
            if ( data !== undefined ) { return data; }
        }
    }
    if ( stopped ) {
        if ( entry.shadow === 1 && entry.filter ) { return { source: 'static', result: 1, raw: entry.filter }; }
        return { source: 'static', result: 1, raw: rule !== null ? `[DNR ${rule.rulesetId} #${rule.ruleId}]` : '[DNR]' };
    }
    if ( entry.shadow === 2 && entry.filter ) { return { source: 'static', result: 2, raw: entry.filter }; }
}

function sink(entry, cls, top, mode) {
    received += 1;
    const hostname = hostnameOf(entry.fullUrl);
    const docHostname = entry.type === 'main_frame' ? hostname : (hostnameOf(entry.origin) || top);
    const details = {
        tstamp: entry.t / 1000 | 0,
        realm: 'network',
        method: String(entry.method ?? '').toLowerCase(),
        type: entry.type,
        tabId: entry.tabId,
        tabDomain: top !== '' ? domainOf(top) : undefined,
        tabHostname: top !== '' ? top : undefined,
        docDomain: docHostname !== '' ? domainOf(docHostname) : undefined,
        docHostname: docHostname !== '' ? docHostname : undefined,
        domain: domainOf(hostname),
        hostname,
        url: entry.fullUrl,
        aliasURL: undefined,
        filter: filterOf(entry, top, hostname, mode),
    };
    buffer.push(JSON.stringify(details));
    if ( buffer.length > MAX_BUFFER ) { buffer.splice(0, buffer.length - MAX_BUFFER); }
    // Rules may have been edited elsewhere since the wording objects were read.
    if ( Date.now() - setsStamp > 5000 ) { refreshSets(); }
}

function release() {
    ownerId = undefined;
    buffer = [];
    sets = null;
    setLoggerSink(null);
    if ( janitor !== null ) { clearInterval(janitor); janitor = null; }
}

async function start(owner) {
    ownerId = owner;
    await loadPSL();
    await refreshSets();
    setLoggerSink(sink);
    if ( janitor === null ) {
        janitor = setInterval(( ) => { if ( Date.now() - lastRead > OBSOLETE_AFTER ) { release(); } }, 10000);
    }
}

const isWeb = url => /^(https?|file):/.test(url ?? '');

const handlers = {
    async readAll(request) {
        if ( ownerId !== undefined && ownerId !== request.ownerId ) { return { unavailable: true }; }
        if ( ownerId === undefined ) { await start(request.ownerId); }
        lastRead = Date.now();
        const entries = buffer;
        buffer = [];
        const settings = await getUboSettings();
        const tabs = (await chrome.tabs.query({})).filter(t => isWeb(t.url));
        const tabIds = tabs.map(t => [ t.id, t.title || t.url ]);
        const token = JSON.stringify(tabIds);
        // As upstream: the tab in front, unless that is one of the extension's own pages
        // (the logger itself), in which case the page keeps the tab it was showing.
        const [ active ] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const response = {
            activeTabId: active !== undefined && isWeb(active.url) ? active.id : undefined,
            colorBlind: settings.colorBlindFriendly === true,
            entries,
            tabIdsToken: token,
            tooltips: settings.tooltipsDisabled !== true,
        };
        if ( token !== request.tabIdsToken ) { response.tabIds = tabIds; }
        return response;
    },
    async releaseView(request) {
        if ( request.ownerId === ownerId ) { release(); }
    },
    async getDomainNames(request) {
        await loadPSL();
        return (Array.isArray(request.targets) ? request.targets : []).map(target => {
            if ( typeof target !== 'string' ) { return ''; }
            return target.includes('/') ? domainOf(hostnameOf(target)) : (domainOf(target) || target);
        });
    },
    async reloadTab(request) {
        if ( typeof request.tabId !== 'number' ) { return; }
        await chrome.tabs.reload(request.tabId, { bypassCache: request.bypassCache === true }).catch(( ) => {});
        if ( request.select ) { await chrome.tabs.update(request.tabId, { active: true }).catch(( ) => {}); }
    },
    async listsFromNetFilter(request) {
        return listsFromNetFilter(request.rawFilter);
    },
    // Not available in this build; the page's controls for them are hidden.
    async listsFromCosmeticFilter() { return {}; },
    async hasInMemoryFilter() { return false; },
    async toggleInMemoryFilter() { return false; },
    async getURLFilteringData(request) {
        return { dirty: false, colors: Object.fromEntries((request.urls ?? []).map(url => [ url, { r: 0, own: false } ])) };
    },
    async setURLFilteringRule() {},
    async saveURLFilteringRules() { return false; },
    async launchElementPicker() {},
    async gotoURL(request) {
        const url = String(request.details?.url ?? '');
        if ( /^https?:\/\//.test(url) ) { await chrome.tabs.create({ url }); }
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:logger' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = Object.hasOwn(handlers, request.msg?.what ?? '') ? handlers[request.msg.what] : undefined;
    if ( typeof fn !== 'function' ) { callback(undefined); return; }
    fn(request.msg, sender).then(callback, e => { console.error('[hybrid logger]', request.msg.what, e); callback(undefined); });
    return true;
});

// For automated tests.
globalThis.hybridLogger = { handle: (msg, sender) => handlers[msg.what](msg, sender), state: ( ) => ({ ownerId, buffered: buffer.length, received }) };
