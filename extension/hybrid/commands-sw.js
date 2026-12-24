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
import { hostnameOf, onExtraChanged, pages, pagesReady } from './pagestore-sw.js';
import { getUboSettings, onUboSettingChanged } from './settings-sw.js';
import { SWITCH_PRIORITY } from './switches.js';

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
        await chrome.tabs.create({ url: own(`hybrid/ubo/logger-ui.html${isWeb(tab.url) ? `#_+${tab.id}` : ''}`) });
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

// Session rules, one per tab, in a range of their own. Rules that look at
// response headers are judged when the response arrives, where the only rule
// they can overrule is the "no large media" switch itself: what the lists or
// the firewall stop was already stopped before the request left.
const ALLOW_ID_BASE = 5190000;
const ALLOW_ID_SPAN = 10000;
const allowId = tabId => ALLOW_ID_BASE + (tabId % ALLOW_ID_SPAN);

// The tabs with an allowance: read once from the rules themselves (which outlive
// the service worker), then kept here.
let allowed = null;
async function allowedTabs() {
    if ( allowed === null ) {
        const rules = await chrome.declarativeNetRequest.getSessionRules();
        allowed ??= new Set(rules.filter(r => r.id >= ALLOW_ID_BASE && r.id < ALLOW_ID_BASE + ALLOW_ID_SPAN).map(r => r.condition.tabIds?.[0]));
    }
    return [ ...allowed ];
}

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
    await allowedTabs();
    allowed.add(tabId);
    await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [ allowId(tabId) ],
        addRules: [ {
            id: allowId(tabId), priority: SWITCH_PRIORITY + 1, action: { type: 'allow' },
            condition: { tabIds: [ tabId ], resourceTypes: [ 'image', 'media' ], responseHeaders: [ { header: 'content-length' } ] },
        } ],
    });
    await pagesReady;
    const p = pages.get(tabId);
    if ( p !== undefined ) { p.extra.largeMedia = 0; p.token += 1; }
    updateMenu(tabId);
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: reloadMedia }).catch(( ) => []);
    return results.reduce((n, r) => n + (r.result ?? 0), 0);
}

async function endAllowance(tabId) {
    if ( (await allowedTabs()).includes(tabId) === false ) { return; }
    allowed.delete(tabId);
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ allowId(tabId) ] }).catch(( ) => {});
}
// As upstream: the allowance lasts until the tab loads another document. Ended
// when the navigation starts, so that the rule is gone before the new
// document's first responses arrive.
chrome.webNavigation.onBeforeNavigate.addListener(details => {
    if ( details.frameId !== 0 || details.tabId < 0 || details.documentLifecycle === 'prerender' ) { return; }
    endAllowance(details.tabId);
});
chrome.tabs.onRemoved.addListener(tabId => { endAllowance(tabId); });

// ---- context menu ----------------------------------------------------------------

const MENU_PICKER = 'hybrid-blockElement';
const MENU_MEDIA = 'hybrid-temporarilyAllowLargeMediaElements';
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
    await pagesReady;
    const visible = (pages.get(tabId)?.extra.largeMedia ?? 0) !== 0;
    await chrome.contextMenus.update(MENU_MEDIA, { visible }).catch(( ) => {});
}

chrome.contextMenus?.onClicked.addListener((info, tab) => {
    if ( tab === undefined || isWeb(tab.url) === false ) { return; }
    if ( info.menuItemId === MENU_PICKER ) {
        chrome.scripting.executeScript({
            files: [ '/js/scripting/css-procedural-api.js', '/js/scripting/tool-overlay.js', '/js/scripting/picker.js' ],
            target: { tabId: tab.id },
        }).catch(e => console.error('[hybrid menu]', e));
    } else if ( info.menuItemId === MENU_MEDIA ) {
        temporarilyAllowLargeMedia(tab.id).catch(e => console.error('[hybrid menu]', e));
    }
});
chrome.tabs.onActivated.addListener(info => { updateMenu(info.tabId); });
chrome.windows?.onFocusChanged.addListener(( ) => {
    chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([ tab ]) => { if ( tab !== undefined ) { updateMenu(tab.id); } });
});
onExtraChanged((tabId, name) => { if ( name === 'largeMedia' || name === 'reset' ) { updateMenu(tabId); } });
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
    buildMenu,
    menuClick: (menuItemId, tabId) => chrome.tabs.get(tabId).then(tab => {
        if ( menuItemId === MENU_MEDIA ) { return temporarilyAllowLargeMedia(tab.id); }
    }),
};
