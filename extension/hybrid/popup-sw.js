/*
    uBO Hybrid — background side of the uBlock Origin popup panel.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    The popup page is uBlock Origin's own (src/popup-fenix.html and its
    script, unmodified). This module answers the messages that page sends,
    in the shape uBlock Origin's background answers them, using what this
    extension has: declarative rules for enforcement, the upstream dynamic
    filtering engine for the firewall pane, and passive observation of
    requests for the counts.

    Observation only counts; it cannot block or modify anything.
*/

import publicSuffixList from './engine/lib/publicsuffixlist/publicsuffixlist.js';
import { MODE_NONE, getDefaultFilteringMode, getFilteringMode } from '../js/mode-manager.js';
import { dynStore } from './dynrules-sw.js';

const KEY_PAGES = 'hybrid.popup.pages';
const KEY_TOTALS = 'hybrid.popup.totals';
const KEY_SETTINGS = 'hybrid.popup.settings';
const KEY_PREVMODE = 'hybrid.popup.prevMode';
const FIREWALL_TYPES = [ '*', 'image', '3p', 'inline-script', '1p-script', '3p-script', '3p-frame' ];
const DEFAULT_SETTINGS = { popupPanelSections: 0b1111, firewallPaneMinimized: true, advancedUserEnabled: true, tooltipsDisabled: false };

const newCounts = ( ) => ({ blocked: { any: 0, frame: 0, script: 0 }, allowed: { any: 0, frame: 0, script: 0 } });
const pages = new Map();    // tabId -> { url, hostname, token, counts, hosts: Map(hostname -> counts) }
let totals = { blocked: 0, allowed: 0 };
let pslReady = false;

const toASCII = hn => { try { return new URL(`http://${hn}/`).hostname; } catch { return hn; } };
const hostnameOf = url => { try { return new URL(url).hostname; } catch { return ''; } };

const ready = (async ( ) => {
    const stored = await chrome.storage.session.get(KEY_PAGES);
    for ( const [ tabId, p ] of Object.entries(stored[KEY_PAGES] ?? {}) ) {
        pages.set(Number(tabId), { ...p, hosts: new Map(p.hosts) });
    }
    totals = { ...totals, ...((await chrome.storage.local.get(KEY_TOTALS))[KEY_TOTALS] ?? {}) };
})();

async function loadPSL() {
    if ( pslReady ) { return; }
    if ( publicSuffixList.getPublicSuffix('example.co.uk') !== 'co.uk' ) {
        const text = await (await fetch(chrome.runtime.getURL('hybrid/shadow/psl.dat'))).text();
        publicSuffixList.parse(text, toASCII);
    }
    pslReady = true;
}
const domainOf = hn => publicSuffixList.getDomain(hn) || hn;

let saveTimer;
function scheduleSave() {
    if ( saveTimer !== undefined ) { return; }
    saveTimer = setTimeout(( ) => {
        saveTimer = undefined;
        const out = {};
        for ( const [ tabId, p ] of pages ) { out[tabId] = { ...p, hosts: [ ...p.hosts ].slice(0, 300) }; }
        chrome.storage.session.set({ [KEY_PAGES]: out });
        chrome.storage.local.set({ [KEY_TOTALS]: totals });
    }, 1500);
}

function pageFor(tabId) {
    let p = pages.get(tabId);
    if ( p === undefined ) {
        p = { url: '', hostname: '', token: 0, counts: newCounts(), hosts: new Map() };
        pages.set(tabId, p);
    }
    return p;
}

// With uBO Lite's popup chosen nobody reads the counts, so nothing is recorded.
let observing = true;

function record(details, blocked) {
    if ( details.tabId < 0 || observing === false ) { return; }
    const p = pageFor(details.tabId);
    const hn = hostnameOf(details.url);
    if ( hn === '' ) { return; }
    let h = p.hosts.get(hn);
    if ( h === undefined ) { h = newCounts(); p.hosts.set(hn, h); }
    const kind = details.type === 'script' ? 'script' : details.type === 'sub_frame' ? 'frame' : null;
    for ( const c of [ p.counts, h ] ) {
        const side = blocked ? c.blocked : c.allowed;
        side.any += 1;
        if ( kind ) { side[kind] += 1; }
    }
    if ( blocked ) { totals.blocked += 1; } else { totals.allowed += 1; }
    p.token += 1;
    scheduleSave();
}

const FILTER = { urls: [ 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*' ] };
chrome.webRequest.onBeforeRequest.addListener(details => {
    if ( details.type !== 'main_frame' || details.tabId < 0 || observing === false ) { return; }
    ready.then(( ) => {
        pages.set(details.tabId, { url: details.url, hostname: hostnameOf(details.url), token: 1, counts: newCounts(), hosts: new Map() });
        scheduleSave();
    });
}, FILTER);
chrome.webRequest.onCompleted.addListener(details => { ready.then(( ) => record(details, false)); }, FILTER);
chrome.webRequest.onBeforeRedirect.addListener(details => {
    // A request redirected to one of the extension's neutered resources was, for the page, blocked.
    if ( /^(chrome-extension|data):/.test(details.redirectUrl) ) { ready.then(( ) => record(details, true)); }
}, FILTER);
chrome.webRequest.onErrorOccurred.addListener(details => {
    if ( details.error === 'net::ERR_BLOCKED_BY_CLIENT' ) { ready.then(( ) => record(details, true)); }
}, FILTER);
chrome.tabs.onRemoved.addListener(tabId => { ready.then(( ) => { if ( pages.delete(tabId) ) { scheduleSave(); } }); });

async function settings() {
    return { ...DEFAULT_SETTINGS, ...((await chrome.storage.local.get(KEY_SETTINGS))[KEY_SETTINGS] ?? {}) };
}

function hostnameDict(p) {
    const dict = Object.create(null);
    for ( const [ hostname, counts ] of p.hosts ) {
        const domain = domainOf(hostname);
        if ( dict[domain] === undefined ) { dict[domain] = { domain, counts: p.hosts.get(domain) ?? newCounts() }; }
        if ( hostname !== domain ) { dict[hostname] = { domain, counts }; }
    }
    return dict;
}

function firewallRules(engine, src, dict) {
    const out = {};
    for ( const type of FIREWALL_TYPES ) {
        const r = engine.lookupRuleData('*', '*', type);
        if ( r !== undefined ) { out[`/ * ${type}`] = r; }
    }
    if ( typeof src !== 'string' || src === '' ) { return out; }
    for ( const type of FIREWALL_TYPES ) {
        const r = engine.lookupRuleData(src, '*', type);
        if ( r !== undefined ) { out[`. * ${type}`] = r; }
    }
    for ( const des in dict ) {
        let r = engine.lookupRuleData('*', des, '*');
        if ( r !== undefined ) { out[`/ ${des} *`] = r; }
        r = engine.lookupRuleData(src, des, '*');
        if ( r !== undefined ) { out[`. ${des} *`] = r; }
    }
    return out;
}

async function popupData(tabId) {
    await ready;
    await loadPSL();
    let tab;
    if ( typeof tabId === 'number' ) {
        tab = await chrome.tabs.get(tabId).catch(( ) => undefined);
    } else {
        [ tab ] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    }
    const rawURL = tab?.url ?? '';
    const isWeb = /^https?:\/\//.test(rawURL);
    const hostname = isWeb ? hostnameOf(rawURL) : '';
    const s = await settings();
    const manifest = chrome.runtime.getManifest();
    const p = tab ? pages.get(tab.id) : undefined;
    const samePage = p !== undefined && p.hostname === hostname;
    const mode = hostname !== '' ? await getFilteringMode(hostname) : MODE_NONE;
    const r = {
        advancedUserEnabled: s.advancedUserEnabled,
        appName: manifest.name,
        appVersion: manifest.version,
        colorBlindFriendly: false,
        cosmeticFilteringSwitch: false,
        firewallPaneMinimized: s.firewallPaneMinimized,
        globalAllowedRequestCount: totals.allowed,
        globalBlockedRequestCount: totals.blocked,
        fontSize: 'unset',
        godMode: false,
        isTrustedSite: hostname === '' || mode === MODE_NONE,
        netFilteringSwitch: hostname !== '' && mode !== MODE_NONE,
        userFiltersAreEnabled: true,
        rawURL,
        pageURL: isWeb ? rawURL : '',
        pageHostname: hostname || 'behind-the-scene',
        pageDomain: hostname ? domainOf(hostname) : '',
        popupBlockedCount: 0,
        popupPanelSections: s.popupPanelSections,
        popupPanelDisabledSections: 0,
        popupPanelLockedSections: 0,
        popupPanelHeightMode: 0,
        popupPanelOrientation: 'unset',
        tabId: tab?.id ?? -1,
        tabTitle: tab?.title ?? '',
        tooltipsDisabled: s.tooltipsDisabled,
        hasUnprocessedRequest: false,
        pageCounts: samePage ? p.counts : newCounts(),
        contentToken: samePage ? p.token : 0,
        canElementPicker: isWeb,
        noPopups: false, noCosmeticFiltering: false, noLargeMedia: false, noRemoteFonts: false, noScripting: false,
        largeMediaCount: 0, remoteFontCount: 0,
        cnameMap: [],
        hybridMode: mode,
        hybridDefaultMode: await getDefaultFilteringMode(),
    };
    r.hostnameDict = samePage ? hostnameDict(p) : {};
    const { session, permanent } = await dynStore.engines();
    r.firewallRules = firewallRules(session, hostname, r.hostnameDict);
    r.matrixIsDirty = hostname !== '' && session.hasSameRules(permanent, hostname, r.hostnameDict) === false;
    return r;
}

const handlers = {
    getPopupData: request => popupData(request.tabId),
    async hasPopupContentChanged(request) {
        await ready;
        return (pages.get(request.tabId)?.token ?? 0) !== request.contentToken;
    },
    async toggleFirewallRule(request) {
        const { srcHostname, desHostname, requestType, action, persist } = request;
        if ( FIREWALL_TYPES.includes(requestType) === false ) { return popupData(request.tabId); }
        await dynStore.edit(({ session, permanent }) => {
            for ( const engine of persist ? [ session, permanent ] : [ session ] ) {
                if ( action !== 0 ) { engine.setCell(srcHostname, desHostname, requestType, action); }
                else { engine.unsetCell(srcHostname, desHostname, requestType); }
            }
        });
        return popupData(request.tabId);
    },
    async saveFirewallRules(request) {
        await dynStore.edit(({ session, permanent }) => {
            permanent.copyRules(session, request.srcHostname, Object.assign(Object.create(null), request.desHostnames));
        });
    },
    async revertFirewallRules(request) {
        await dynStore.edit(({ session, permanent }) => {
            session.copyRules(permanent, request.srcHostname, Object.assign(Object.create(null), request.desHostnames));
        });
        return popupData(request.tabId);
    },
    // Per-site switches are not implemented; the panel hides them.
    toggleHostnameSwitch: request => popupData(request.tabId),
    async userSettings(request) {
        if ( typeof request.name !== 'string' || (request.name in DEFAULT_SETTINGS) === false ) { return; }
        const s = await settings();
        if ( request.value !== undefined ) {
            s[request.name] = request.value;
            await chrome.storage.local.set({ [KEY_SETTINGS]: s });
        }
        return s[request.name];
    },
    async reloadTab(request) {
        await chrome.tabs.reload(request.tabId, { bypassCache: request.bypassCache === true });
    },
    async gotoURL(request) {
        const target = String(request.details?.url ?? '');
        const url = target.startsWith('logger-ui.html') ? chrome.runtime.getURL('hybrid/diag.html#diagnostics')
            : target.startsWith('dashboard.html') ? chrome.runtime.getURL('dashboard.html')
            : /^https:\/\//.test(target) ? target
            : chrome.runtime.getURL('hybrid/diag.html');
        await chrome.tabs.create({ url });
    },
    async launchElementPicker(request) {
        const files = request.zap
            ? [ '/js/scripting/tool-overlay.js', '/js/scripting/zapper.js' ]
            : [ '/js/scripting/css-procedural-api.js', '/js/scripting/tool-overlay.js', '/js/scripting/picker.js' ];
        await chrome.scripting.executeScript({ files, target: { tabId: request.tabId } });
    },
    getScriptCount: async ( ) => 0,
    getHiddenElementCount: async ( ) => 0,
    dismissUnprocessedRequest: async ( ) => {},
    launchReporter: async ( ) => {},
    // The power button. Turning filtering back on restores the mode the site had before.
    async toggleTrustedStatus(request) {
        const hostname = hostnameOf(request.url);
        if ( hostname === '' ) { return; }
        const prev = (await chrome.storage.local.get(KEY_PREVMODE))[KEY_PREVMODE] ?? {};
        const before = await getFilteringMode(hostname);
        let level;
        if ( request.state ) {          // state === true: the panel is now "off"
            if ( before !== MODE_NONE ) { prev[hostname] = before; }
            level = MODE_NONE;
        } else {
            level = prev[hostname] ?? await getDefaultFilteringMode();
            if ( level === MODE_NONE ) { level = 3; }
            delete prev[hostname];
        }
        await chrome.storage.local.set({ [KEY_PREVMODE]: prev });
        return { hostname, level };     // the panel page applies it through uBO Lite's own message
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:popupPanel' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = handlers[request.msg?.what];
    if ( typeof fn !== 'function' ) { callback(undefined); return; }
    fn(request.msg).then(callback, e => { console.error('[hybrid popup]', request.msg.what, e); callback(undefined); });
    return true;
});

// Which popup the toolbar button opens: uBlock Origin's panel (default) or uBO Lite's.
const KEY_UI = 'hybrid.ui.popup';
async function applyPopupChoice() {
    const choice = (await chrome.storage.local.get(KEY_UI))[KEY_UI] ?? 'ubo';
    await chrome.action.setPopup({ popup: choice === 'lite' ? 'popup.html' : 'hybrid/ubo/popup-fenix.html' });
    observing = choice !== 'lite';
    if ( observing === false && pages.size !== 0 ) { pages.clear(); chrome.storage.session.remove(KEY_PAGES); }
    return choice;
}
applyPopupChoice();

// For automated tests and the settings page.
globalThis.hybridPopup = {
    getData: popupData,
    handle: msg => handlers[msg.what](msg),
    async setPopupChoice(choice) { await chrome.storage.local.set({ [KEY_UI]: choice === 'lite' ? 'lite' : 'ubo' }); return applyPopupChoice(); },
    getPopupChoice: applyPopupChoice,
};
chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:ui:setPopup' && request?.what !== 'hybrid:ui:getPopup' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    (request.what === 'hybrid:ui:setPopup' ? globalThis.hybridPopup.setPopupChoice(request.arg) : applyPopupChoice()).then(callback, ( ) => callback(undefined));
    return true;
});
