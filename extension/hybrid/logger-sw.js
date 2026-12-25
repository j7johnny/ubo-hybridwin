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
    Tabs closed as popups or popunders have entries too (popunder-sw.js).
    Not available: scriptlets, procedural cosmetic filters, the DOM inspector,
    temporary exception filters.

    Requests are observed only while a logger page is open and polling; the
    entries live in memory until it has read them.
*/

import { setCosmeticLogSink } from './cosmetic-count-sw.js';
import { listsFromCosmeticFilter, listsFromNetFilter, setLoggerSink } from './diag-sw.js';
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
        // URL rules come before hostname rules, as upstream. A noop URL rule is not
        // enforced in this build, so it explains nothing.
        const u = sets.urlFiltering.evaluateZ(top, entry.fullUrl, entry.type);
        if ( (u === 1 && stopped) || (u === 2 && stopped === false) ) {
            const data = sets.urlFiltering.toLogData();
            if ( data !== undefined ) { return data; }
        }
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

// Cosmetic filters that match in a document, worded and shaped as upstream's
// logCosmeticFilters() in messaging.js.
async function cosmeticSink({ tabId, frameUrl, selectors }) {
    const tab = await chrome.tabs.get(tabId).catch(( ) => undefined);
    const top = hostnameOf(tab?.url ?? '');
    const hostname = hostnameOf(frameUrl);
    if ( ownerId === undefined ) { return; }
    const tstamp = Date.now() / 1000 | 0;
    for ( const selector of [ ...selectors ].sort() ) {
        buffer.push(JSON.stringify({
            tstamp,
            realm: 'cosmetic',
            type: 'dom',
            tabId,
            tabDomain: top !== '' ? domainOf(top) : undefined,
            tabHostname: top !== '' ? top : undefined,
            docDomain: hostname !== '' ? domainOf(hostname) : undefined,
            docHostname: hostname !== '' ? hostname : undefined,
            domain: hostname !== '' ? domainOf(hostname) : undefined,
            hostname: hostname !== '' ? hostname : undefined,
            url: frameUrl,
            filter: { source: 'cosmetic', raw: `##${selector}` },
        }));
    }
    if ( buffer.length > MAX_BUFFER ) { buffer.splice(0, buffer.length - MAX_BUFFER); }
}

// A tab closed as a popup or as a popunder, shaped as upstream's entries
// (src/js/tab.js): for a popup, the popup's address in the tab that opened it;
// for a popunder, the address the old tab was sent to, in the tab that stays.
export function logPopup({ type, url, tabId, tabUrl, raw, filter }) {
    if ( ownerId === undefined ) { return false; }
    const top = hostnameOf(tabUrl);
    const hostname = hostnameOf(url);
    buffer.push(JSON.stringify({
        tstamp: Date.now() / 1000 | 0,
        realm: 'network',
        type,
        tabId,
        tabDomain: top !== '' ? domainOf(top) : undefined,
        tabHostname: top !== '' ? top : undefined,
        docDomain: top !== '' ? domainOf(top) : undefined,
        docHostname: top !== '' ? top : undefined,
        domain: hostname !== '' ? domainOf(hostname) : undefined,
        hostname: hostname !== '' ? hostname : undefined,
        url,
        filter: filter ?? { source: 'static', result: 1, raw },
    }));
    if ( buffer.length > MAX_BUFFER ) { buffer.splice(0, buffer.length - MAX_BUFFER); }
    return true;
}

function release() {
    ownerId = undefined;
    buffer = [];
    sets = null;
    setLoggerSink(null);
    setCosmeticLogSink(null);
    if ( janitor !== null ) { clearInterval(janitor); janitor = null; }
}

async function start(owner) {
    ownerId = owner;
    await loadPSL();
    await refreshSets();
    setLoggerSink(sink);
    setCosmeticLogSink(cosmeticSink);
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
        // As upstream, the list has an entry for requests that belong to no tab.
        const tabIds = [ ...tabs.map(t => [ t.id, t.title || t.url ]), [ -1, chrome.i18n.getMessage('logBehindTheScene') || 'Tabless' ] ];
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
    async listsFromCosmeticFilter(request) { return await listsFromCosmeticFilter(request.rawFilter) ?? {}; },
    async hasInMemoryFilter() { return false; },
    async toggleInMemoryFilter() { return false; },
    // URL rules, as upstream's messaging.js (getURLFilteringData, toggleURLFilteringRule).
    async getURLFilteringData(request) {
        const { session, permanent } = await dynStore.sets();
        const { context, type } = request;
        const colors = {};
        const response = { dirty: false, colors };
        const ownIn = (engine, url) => engine.r !== 0 && engine.context === context && engine.url === url && engine.type === type;
        for ( const url of request.urls ?? [] ) {
            const entry = colors[url] = { r: 0, own: false };
            if ( session.urlFiltering.evaluateZ(context, url, type) !== 0 ) {
                entry.r = session.urlFiltering.r;
                entry.own = ownIn(session.urlFiltering, url);
            }
            if ( response.dirty ) { continue; }
            permanent.urlFiltering.evaluateZ(context, url, type);
            response.dirty = entry.own !== ownIn(permanent.urlFiltering, url) || session.urlFiltering.r !== permanent.urlFiltering.r;
        }
        return response;
    },
    async setURLFilteringRule(request) {
        const { context, url, type, action } = request;
        if ( typeof context !== 'string' || typeof url !== 'string' || typeof type !== 'string' || [ 0, 1, 2, 3 ].includes(action) === false ) { return; }
        if ( url.indexOf('://') <= 0 || /\s/.test(`${context}${url}${type}`) ) { return; }
        await dynStore.edit(({ session, permanent }) => {
            const changed = session.urlFiltering.setRule(context, url, type, action);
            if ( changed && request.persist === true ) { permanent.urlFiltering.setRule(context, url, type, action); }
        });
        await refreshSets();
    },
    async saveURLFilteringRules(request) {
        let changed = false;
        await dynStore.edit(({ session, permanent }) => {
            changed = permanent.urlFiltering.copyRules(session.urlFiltering, request.context, request.urls ?? [], request.type);
        });
        return changed;
    },
    async launchElementPicker() {},
    async gotoURL(request) {
        let url = String(request.details?.url ?? '');
        // Upstream shows the source of scripts, style sheets and documents in its
        // code viewer, which is not part of this build: open the address itself.
        const viewer = /^code-viewer\.html\?url=([^&]+)/.exec(url);
        if ( viewer !== null ) { try { url = decodeURIComponent(viewer[1]); } catch { return; } }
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
// One logger at a time (a second page would be told the first one owns the
// data): like upstream, opening the logger goes to the one that is open.
export async function openLogger(tabId) {
    const base = chrome.runtime.getURL('hybrid/ubo/logger-ui.html');
    const url = `${base}${Number.isInteger(tabId) ? `#_+${tabId}` : ''}`;
    const existing = (await chrome.tabs.query({})).find(t => typeof t.url === 'string' && t.url.split('#')[0] === base);
    if ( existing === undefined ) { return chrome.tabs.create({ url }); }
    // Without a tab to show, the page is left as it is: a new address would load it again and lose what it lists.
    await chrome.tabs.update(existing.id, Number.isInteger(tabId) === false || existing.url === url ? { active: true } : { active: true, url });
    await chrome.windows.update(existing.windowId, { focused: true }).catch(( ) => {});
    return existing;
}

globalThis.hybridLogger = { open: tabId => openLogger(tabId), handle: (msg, sender) => handlers[msg.what](msg, sender), state: ( ) => ({ ownerId, buffered: buffer.length, received }) };
