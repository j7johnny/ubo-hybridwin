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

import { MODE_NONE, getDefaultFilteringMode, getFilteringMode, setFilteringMode } from '../js/mode-manager.js';
import { registerContentScripts } from '../js/scripting-manager.js';
import { registerUserScripts } from '../js/compiled-filters.js';
import { dynStore } from './dynrules-sw.js';
import { domainOf, hostnameOf, loadPSL, newCounts, pageTotals as totals, pages, pagesReady as ready, setObserving } from './pagestore-sw.js';
import { SWITCH_NAMES } from './switches.js';
import { getUboSettings, setUboSetting } from './settings-sw.js';
import { openLogger } from './logger-sw.js';
import { hiddenElementCount } from './cosmetic-count-sw.js';

const KEY_PREVMODE = 'hybrid.popup.prevMode';
const FIREWALL_TYPES = [ '*', 'image', '3p', 'inline-script', '1p-script', '3p-script', '3p-frame' ];

const settings = getUboSettings;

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
        colorBlindFriendly: s.colorBlindFriendly,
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
        cnameMap: [],
        hybridMode: mode,
        hybridDefaultMode: await getDefaultFilteringMode(),
    };
    r.hostnameDict = samePage ? hostnameDict(p) : {};
    const { session, permanent } = await dynStore.sets();
    r.firewallRules = firewallRules(session.firewall, hostname, r.hostnameDict);
    const sw = name => hostname !== '' && session.switches.evaluateZ(name, hostname);
    r.noPopups = sw('no-popups');
    r.noCosmeticFiltering = sw('no-cosmetic-filtering');
    r.noLargeMedia = sw('no-large-media');
    r.noRemoteFonts = sw('no-remote-fonts');
    r.noScripting = sw('no-scripting');
    r.popupBlockedCount = samePage ? p.extra.popups : 0;
    r.largeMediaCount = samePage ? p.extra.largeMedia : 0;
    r.remoteFontCount = samePage ? p.extra.fonts : 0;
    r.matrixIsDirty = hostname !== '' && (
        session.firewall.hasSameRules(permanent.firewall, hostname, r.hostnameDict) === false ||
        session.switches.hasSameRules(permanent.switches, hostname) === false
    );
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
            for ( const engine of persist ? [ session.firewall, permanent.firewall ] : [ session.firewall ] ) {
                if ( action !== 0 ) { engine.setCell(srcHostname, desHostname, requestType, action); }
                else { engine.unsetCell(srcHostname, desHostname, requestType); }
            }
        });
        return popupData(request.tabId);
    },
    async saveFirewallRules(request) {
        await dynStore.edit(({ session, permanent }) => {
            permanent.firewall.copyRules(session.firewall, request.srcHostname, Object.assign(Object.create(null), request.desHostnames));
            permanent.switches.copyRules(session.switches, request.srcHostname);
        });
    },
    async revertFirewallRules(request) {
        await dynStore.edit(({ session, permanent }) => {
            session.firewall.copyRules(permanent.firewall, request.srcHostname, Object.assign(Object.create(null), request.desHostnames));
            session.switches.copyRules(permanent.switches, request.srcHostname);
        });
        return popupData(request.tabId);
    },
    // Per-site switches, as µb.toggleHostnameSwitch does.
    async toggleHostnameSwitch(request) {
        if ( SWITCH_NAMES.includes(request.name) && typeof request.hostname === 'string' && request.hostname !== '' ) {
            await dynStore.edit(({ session, permanent }) => {
                const changed = session.switches.toggleZ(request.name, request.hostname, request.deep === true, request.state);
                if ( changed && request.persist === true ) {
                    permanent.switches.toggleZ(request.name, request.hostname, request.deep === true, request.state);
                }
            });
        }
        return popupData(request.tabId);
    },
    async userSettings(request) {
        if ( request.value !== undefined ) { await setUboSetting(request.name, request.value); }
        return (await settings())[request.name];
    },
    async reloadTab(request) {
        await chrome.tabs.reload(request.tabId, { bypassCache: request.bypassCache === true });
    },
    async gotoURL(request) {
        const target = String(request.details?.url ?? '');
        if ( target.startsWith('logger-ui.html') ) {
            const id = /#_\+(\d+)$/.exec(target)?.[1];
            await openLogger(id !== undefined ? Number(id) : undefined);
            return;
        }
        const url = target.startsWith('logger-ui.html') ? chrome.runtime.getURL(`hybrid/ubo/${target}`)
            : target.startsWith('dashboard.html') ? chrome.runtime.getURL(`hybrid/ubo/${target}`)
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
    // The number shown on the "no scripting" switch. Counted in the page the way
    // upstream's dom-survey-scripts.js counts: external scripts, plus one if
    // there is any inline script.
    async getScriptCount(request) {
        const [ r ] = await chrome.scripting.executeScript({
            target: { tabId: request.tabId },
            func: ( ) => {
                let inline = 0, n = 0;
                for ( const script of document.scripts ) {
                    if ( /^(data:|blob:|$)/.test(script.src) ) { inline = 1; continue; }
                    if ( ++n === 99 ) { break; }
                }
                n += inline;
                if ( n === 0 && document.querySelector('a[href^="javascript:"]') !== null ) { n = 1; }
                return n;
            },
        }).catch(( ) => [ { result: 0 } ]);
        return r?.result ?? 0;
    },
    // The number on the "no cosmetic filtering" switch (asked for when the pointer is over it).
    getHiddenElementCount: async request => hiddenElementCount(request.tabId),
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
        // As uBO Lite's own 'setFilteringMode' handler does; done here in one go so
        // that closing the popup at the wrong moment cannot leave it half done.
        const after = await setFilteringMode(hostname, level);
        await Promise.all([ registerContentScripts(), registerUserScripts() ]);
        return { hostname, level: after };
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:popupPanel' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = Object.hasOwn(handlers, request.msg?.what ?? '') ? handlers[request.msg.what] : undefined;
    if ( typeof fn !== 'function' ) { callback(undefined); return; }
    fn(request.msg).then(callback, e => { console.error('[hybrid popup]', request.msg.what, e); callback(undefined); });
    return true;
});

// Which popup the toolbar button opens: uBlock Origin's panel (default) or uBO Lite's.
const KEY_UI = 'hybrid.ui.popup';
async function applyPopupChoice() {
    const choice = (await chrome.storage.local.get(KEY_UI))[KEY_UI] ?? 'ubo';
    await chrome.action.setPopup({ popup: choice === 'lite' ? 'popup.html' : 'hybrid/ubo/popup-fenix.html' });
    setObserving(choice !== 'lite');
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
