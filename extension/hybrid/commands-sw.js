/*
    uBO Hybrid — keyboard commands and the context menu, as uBlock Origin has
    them (its commands.js and contextmenu.js), on this backend.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Commands (no keys assigned; the user assigns them at chrome://extensions/shortcuts):
      open-dashboard, launch-logger, relax-blocking-mode,
      toggle-cosmetic-filtering, toggle-javascript.
    The zapper and the picker keep uBO Lite's own two commands.

    Context menu:
      "Block element…"                          starts uBO Lite's picker in the tab.
      "Temporarily allow large media elements"  shown while the tab has large media
          blocked by the "no large media" switch. Until the tab navigates, large
          media is let through in that tab, and what was blocked is loaded again.
*/

import { MODE_NONE, getFilteringMode } from '../js/mode-manager.js';
import { dynStore } from './dynrules-sw.js';
import { openLogger } from './logger-sw.js';
import { hostnameOf } from './pagestore-sw.js';
import { getUboSettings, onUboSettingChanged } from './settings-sw.js';
import { SWITCH_PRIORITY, switchFromRuleId } from './switches.js';

const isWeb = url => /^https?:\/\//.test(url ?? '');
const own = path => chrome.runtime.getURL(path);

// ---- commands ----------------------------------------------------------------

// uBlock Origin's default blocking profiles (its hidden setting `blockingProfiles`):
// bit 1 no-scripting, bit 2 block 3p, bit 3 block 3p-script, bit 4 block 3p-frame;
// bit 0 says whether the tab is reloaded after relaxing.
const BLOCKING_PROFILES = [ 0b11111, 0b11010, 0b11001, 0b00001 ];

export async function blockingModeOf(hostname) {
    const { session } = await dynStore.sets();
    const s = await getUboSettings();
    let bits = 0;
    if ( session.switches.evaluateZ('no-scripting', hostname) ) { bits |= 0b00010; }
    if ( s.advancedUserEnabled ) {
        if ( session.firewall.evaluateCellZY(hostname, '*', '3p') === 1 ) { bits |= 0b00100; }
        if ( session.firewall.evaluateCellZY(hostname, '*', '3p-script') === 1 ) { bits |= 0b01000; }
        if ( session.firewall.evaluateCellZY(hostname, '*', '3p-frame') === 1 ) { bits |= 0b10000; }
    }
    return bits;
}

// As upstream's relaxBlockingMode(): step to the next less strict profile, for
// this site and this session only.
async function relaxBlockingMode(tab) {
    const hn = hostnameOf(tab.url);
    if ( hn === '' || await getFilteringMode(hn) === MODE_NONE ) { return false; }
    const cur = await blockingModeOf(hn);
    const next = BLOCKING_PROFILES.find(bits => (cur & bits & ~1) !== cur);
    if ( next === undefined ) { return false; }
    const s = await getUboSettings();
    await dynStore.edit(({ session }) => {
        if ( (cur & 0b00010) !== 0 && (next & 0b00010) === 0 ) { session.switches.toggleZ('no-scripting', hn, false, false); }
        if ( s.advancedUserEnabled === false ) { return; }
        for ( const [ bit, type ] of [ [ 0b00100, '3p' ], [ 0b01000, '3p-script' ], [ 0b10000, '3p-frame' ] ] ) {
            if ( (cur & bit) !== 0 && (next & bit) === 0 ) { session.firewall.setCell(hn, '*', type, 3); }
        }
    });
    if ( (next & 1) !== 0 ) { await chrome.tabs.reload(tab.id); }
    return true;
}

async function toggleSwitch(name, tab) {
    const hn = hostnameOf(tab.url);
    if ( hn === '' ) { return false; }
    await dynStore.edit(({ session }) => { session.switches.toggleZ(name, hn, false); });
    return true;
}

export async function runCommand(command, tab) {
    if ( command === 'open-dashboard' ) {
        await chrome.tabs.create({ url: own('hybrid/ubo/dashboard.html') });
        return true;
    }
    if ( tab === undefined || tab === null ) {
        [ tab ] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    }
    if ( tab === undefined ) { return false; }
    switch ( command ) {
    case 'launch-logger':
        await openLogger(isWeb(tab.url) ? tab.id : undefined);
        return true;
    case 'relax-blocking-mode':
        return isWeb(tab.url) && relaxBlockingMode(tab);
    case 'toggle-cosmetic-filtering':
        return isWeb(tab.url) && toggleSwitch('no-cosmetic-filtering', tab);
    case 'toggle-javascript':
        if ( isWeb(tab.url) === false || await toggleSwitch('no-scripting', tab) === false ) { return false; }
        await chrome.tabs.reload(tab.id);
        return true;
    default:
        return false;
    }
}

chrome.commands?.onCommand.addListener((command, tab) => {
    runCommand(command, tab).catch(e => console.error('[hybrid commands]', command, e));
});

// ---- temporarily allow large media ---------------------------------------------

// How much large media the switch stopped in each tab's current document. Kept
// here, not in the page store: that one is empty while the uBO Lite popup is
// the one in use, and the menu entry must work then too.
const KEY_LARGE_MEDIA = 'hybrid.largeMediaByTab';
let stopped = null;                  // Map(tabId -> count)
let stoppedSave = null;
async function stoppedByTab() {
    if ( stopped === null ) {
        const stored = (await chrome.storage.session.get(KEY_LARGE_MEDIA))[KEY_LARGE_MEDIA] ?? {};
        stopped ??= new Map(Object.entries(stored).map(([ id, n ]) => [ Number(id), n ]));
    }
    return stopped;
}
function saveStopped() {
    if ( stoppedSave !== null ) { return; }
    stoppedSave = setTimeout(( ) => {
        stoppedSave = null;
        if ( stopped !== null ) { chrome.storage.session.set({ [KEY_LARGE_MEDIA]: Object.fromEntries(stopped) }); }
    }, 300);
}
async function setStopped(tabId, n) {
    const map = await stoppedByTab();
    if ( (map.get(tabId) ?? 0) === n ) { return; }
    if ( n === 0 ) { map.delete(tabId); } else { map.set(tabId, n); }
    saveStopped();
    updateMenu(tabId);
}
// Available to unpacked extensions, which is how this build is installed.
chrome.declarativeNetRequest.onRuleMatchedDebug?.addListener(info => {
    if ( info.rule.rulesetId !== '_dynamic' || info.request.tabId < 0 ) { return; }
    if ( switchFromRuleId(info.rule.ruleId) !== 'no-large-media' ) { return; }
    stoppedByTab().then(map => setStopped(info.request.tabId, (map.get(info.request.tabId) ?? 0) + 1));
});

// Session rules, one per tab, in a range of their own. Rules that look at
// response headers are judged when the response arrives, where the only rule
// they can overrule is the "no large media" switch itself: what the lists or
// the firewall stop was already stopped before the request left.
const ALLOW_ID_BASE = 5190000;
const ALLOW_ID_SPAN = 10000;

// The tabs with an allowance and the rule each has: read once from the rules
// themselves (which outlive the service worker), then kept here.
let allowed = null;                  // Map(tabId -> ruleId)
async function allowances() {
    if ( allowed === null ) {
        const rules = await chrome.declarativeNetRequest.getSessionRules();
        allowed ??= new Map(rules.filter(r => r.id >= ALLOW_ID_BASE && r.id < ALLOW_ID_BASE + ALLOW_ID_SPAN && Number.isInteger(r.condition.tabIds?.[0])).map(r => [ r.condition.tabIds[0], r.id ]));
    }
    return allowed;
}
const allowedTabs = async ( ) => [ ...(await allowances()).keys() ];

// Runs in every frame of the tab: fetch again what did not load.
function reloadMedia() {
    let n = 0;
    for ( const img of document.querySelectorAll('img') ) {
        if ( img.complete === false || img.naturalWidth !== 0 || img.currentSrc === '' && img.src === '' ) { continue; }
        if ( img.srcset !== '' ) { const v = img.srcset; img.srcset = ''; img.srcset = v; }
        if ( img.src !== '' ) { const v = img.getAttribute('src'); img.removeAttribute('src'); img.setAttribute('src', v); }
        n += 1;
    }
    for ( const media of document.querySelectorAll('video, audio') ) {
        if ( media.error === null && media.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE ) { continue; }
        media.load();
        n += 1;
    }
    return n;
}

export async function temporarilyAllowLargeMedia(tabId) {
    const map = await allowances();
    let id = map.get(tabId);
    if ( id === undefined ) {
        const used = new Set(map.values());
        for ( id = ALLOW_ID_BASE; used.has(id); id++ );
        if ( id >= ALLOW_ID_BASE + ALLOW_ID_SPAN ) { return 0; }
        map.set(tabId, id);
    }
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ id ], addRules: [ allowRule(id, tabId) ] });
    await setStopped(tabId, 0);
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: reloadMedia }).catch(( ) => []);
    return results.reduce((n, r) => n + (r.result ?? 0), 0);
}

async function endAllowance(tabId) {
    const map = await allowances();
    const id = map.get(tabId);
    if ( id === undefined ) { return; }
    map.delete(tabId);
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ id ] }).catch(( ) => {});
}
// As upstream: the allowance, and the count, last until the tab shows another
// document. The rule has to be gone before the new document's first responses
// arrive, so it is taken away when a navigation of the tab starts; a navigation
// that does not replace the document (a download, a 204 answer, one that is
// cancelled) gives it back. A document that was loaded ahead of time
// (prerendered) takes the tab over without a navigation starting: covered by
// the commit.
const suspended = new Map();         // tabId -> rule id, between the start of a navigation and its outcome
const allowRule = (id, tabId) => ({
    id, priority: SWITCH_PRIORITY + 1, action: { type: 'allow' },
    condition: { tabIds: [ tabId ], resourceTypes: [ 'image', 'media' ], responseHeaders: [ { header: 'content-length' } ] },
});
chrome.webNavigation.onBeforeNavigate.addListener(async details => {
    if ( details.frameId !== 0 || details.tabId < 0 || details.documentLifecycle === 'prerender' ) { return; }
    const map = await allowances();
    const id = map.get(details.tabId);
    if ( id === undefined ) { return; }
    suspended.set(details.tabId, id);
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ id ] }).catch(( ) => {});
});
chrome.webNavigation.onErrorOccurred.addListener(async details => {
    if ( details.frameId !== 0 || details.tabId < 0 || details.documentLifecycle === 'prerender' ) { return; }
    const id = suspended.get(details.tabId);
    if ( id === undefined ) { return; }
    suspended.delete(details.tabId);
    if ( (await allowances()).get(details.tabId) !== id ) { return; }
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ id ], addRules: [ allowRule(id, details.tabId) ] }).catch(( ) => {});
});
chrome.webNavigation.onCommitted.addListener(details => {
    if ( details.frameId !== 0 || details.tabId < 0 || details.documentLifecycle !== 'active' ) { return; }
    suspended.delete(details.tabId);
    endAllowance(details.tabId);
    setStopped(details.tabId, 0);
});
chrome.tabs.onRemoved.addListener(tabId => { suspended.delete(tabId); endAllowance(tabId); setStopped(tabId, 0); });

// ---- context menu ----------------------------------------------------------------

export const MENU_PICKER = 'hybrid-blockElement';
const MENU_MEDIA = 'hybrid-temporarilyAllowLargeMediaElements';
const MENU_SUBSCRIBE = 'hybrid-subscribeToList';
const PAGES = [ 'http://*/*', 'https://*/*' ];
let building = Promise.resolve();

function buildMenu() {
    building = building.then(async ( ) => {
        if ( chrome.contextMenus === undefined ) { return; }
        await chrome.contextMenus.removeAll();
        const s = await getUboSettings();
        if ( s.contextMenuEnabled === false ) { return; }
        const create = props => new Promise(resolve => chrome.contextMenus.create(props, ( ) => { void chrome.runtime.lastError; resolve(); }));
        await create({ id: MENU_PICKER, title: chrome.i18n.getMessage('pickerContextMenuEntry') || 'Block element…', contexts: [ 'all' ], documentUrlPatterns: PAGES });
        await create({ id: MENU_MEDIA, title: chrome.i18n.getMessage('contextMenuTemporarilyAllowLargeMediaElements') || 'Temporarily allow large media elements', contexts: [ 'all' ], documentUrlPatterns: PAGES, visible: false });
        // As upstream: on links that offer a filter list ("abp:subscribe?location=…").
        await create({ id: MENU_SUBSCRIBE, title: chrome.i18n.getMessage('contextMenuSubscribeToList') || 'Subscribe to filter list…', contexts: [ 'link' ], targetUrlPatterns: [ 'abp:*', 'https://subscribe.adblockplus.org/*' ] });
        const [ tab ] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if ( tab !== undefined ) { await updateMenu(tab.id); }
    }).catch(e => console.error('[hybrid menu]', e));
    return building;
}

// The second entry is offered only where it has something to do.
async function updateMenu(tabId) {
    if ( chrome.contextMenus === undefined ) { return; }
    const [ tab ] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if ( tab === undefined || tab.id !== tabId ) { return; }
    const visible = ((await stoppedByTab()).get(tabId) ?? 0) !== 0;
    await chrome.contextMenus.update(MENU_MEDIA, { visible }).catch(( ) => {});
}

// Upstream's onSubscribeToList (contextmenu.js): the link names the list's
// address and title; a page of this extension then asks before anything is fetched.
export function subscribePageFor(linkUrl) {
    let parsed;
    try { parsed = new URL(linkUrl); } catch { return; }
    const location = parsed.searchParams.get('location');
    if ( location === null || /^https?:\/\/\S+$/.test(location) === false ) { return; }
    const title = parsed.searchParams.get('title') || '?';
    return own(`hybrid/ubo/asset-viewer.html?url=${encodeURIComponent(location)}&title=${encodeURIComponent(title)}&subscribe=1`);
}

// uBO Lite's element picker, started the way uBO Lite's own popup starts it.
const startPicker = tabId => chrome.scripting.executeScript({
    files: [ '/js/scripting/css-procedural-api.js', '/js/scripting/tool-overlay.js', '/js/scripting/picker.js' ],
    target: { tabId },
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
    if ( info.menuItemId === MENU_SUBSCRIBE ) {
        const url = subscribePageFor(info.linkUrl ?? '');
        if ( url !== undefined ) { chrome.tabs.create({ url }).catch(e => console.error('[hybrid menu]', e)); }
        return;
    }
    if ( tab === undefined || isWeb(tab.url) === false ) { return; }
    if ( info.menuItemId === MENU_PICKER ) {
        startPicker(tab.id).catch(e => console.error('[hybrid menu]', e));
    } else if ( info.menuItemId === MENU_MEDIA ) {
        temporarilyAllowLargeMedia(tab.id).catch(e => console.error('[hybrid menu]', e));
    }
});
chrome.tabs.onActivated.addListener(info => { updateMenu(info.tabId); });
chrome.windows?.onFocusChanged.addListener(( ) => {
    chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([ tab ]) => { if ( tab !== undefined ) { updateMenu(tab.id); } });
});
onUboSettingChanged(name => { if ( name === 'contextMenuEnabled' ) { return buildMenu(); } });

// Menu entries last for the life of the installed copy; they are made again when
// the extension is installed, updated, or the browser starts.
chrome.runtime.onInstalled.addListener(( ) => { buildMenu(); });
chrome.runtime.onStartup.addListener(( ) => { buildMenu(); });

// For automated tests.
globalThis.hybridCommands = {
    run: (command, tabId) => chrome.tabs.get(tabId).then(tab => runCommand(command, tab)),
    blockingModeOf,
    allowLargeMedia: tabId => temporarilyAllowLargeMedia(tabId),
    allowedTabs,
    endAllowance,
    stoppedByTab: async ( ) => Object.fromEntries(await stoppedByTab()),
    buildMenu,
    subscribePageFor,
    menuClick: (menuItemId, tabId) => chrome.tabs.get(tabId).then(tab => {
        if ( menuItemId === MENU_MEDIA ) { return temporarilyAllowLargeMedia(tab.id); }
        if ( menuItemId === MENU_PICKER ) { return startPicker(tab.id).then(( ) => true); }
    }),
};
