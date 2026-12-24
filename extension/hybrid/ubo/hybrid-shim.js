/*
    uBO Hybrid — stands in for uBlock Origin's vapi-client.js in the popup.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    uBlock Origin's pages talk to its background through vAPI.messaging. Here
    those messages go to this extension's service worker (hybrid/popup-sw.js
    for the popup panel, hybrid/dashboard-sw.js for the dashboard), which
    answers in the same shape.
*/
'use strict';

self.browser ??= self.chrome;
// uBlock Origin's webext.js expects the MV2 name.
try { chrome.browserAction ??= chrome.action; } catch { /* read-only in some contexts */ }
// ...and wraps APIs this extension has no permission for; give it inert stand-ins.
try {
    const inert = { addListener() {}, removeListener() {}, hasListener: ( ) => false };
    chrome.contextMenus ??= { onClicked: inert, create() {}, update() {}, remove() {}, removeAll() {} };
    const setting = { get() {}, set() {}, clear() {} };
    chrome.privacy ??= { network: { networkPredictionEnabled: setting, webRTCIPHandlingPolicy: setting }, websites: { hyperlinkAuditingEnabled: setting } };
} catch { /* nothing to do */ }
self.vAPI ??= {};

(( ) => {
    const LS = 'hybrid.popup.ls.';
    const background = msg => chrome.runtime.sendMessage({ what: 'hybrid:popupPanel', msg }).catch(( ) => undefined);

    const localStorageCall = async (fn, args) => {
        const key = LS + String(args[0] ?? '');
        if ( fn === 'getItemAsync' ) { return (await chrome.storage.local.get(key))[key] ?? null; }
        if ( fn === 'setItem' ) { await chrome.storage.local.set({ [key]: args[1] }); return; }
        if ( fn === 'removeItem' ) { await chrome.storage.local.remove(key); return; }
        if ( fn === 'clear' ) {
            const all = await chrome.storage.local.get();
            await chrome.storage.local.remove(Object.keys(all).filter(k => k.startsWith(LS)));
        }
    };

    vAPI.messaging = {
        async send(channel, msg) {
            if ( channel === 'vapi' && msg?.what === 'localStorage' ) { return localStorageCall(msg.fn, msg.args ?? []); }
            if ( channel === 'dom' ) {
                if ( msg?.what !== 'uiStyles' ) { return undefined; }
                const st = (await chrome.storage.local.get('hybrid.ubo.settings'))['hybrid.ubo.settings'] ?? {};
                return { uiTheme: st.uiTheme ?? 'auto', uiAccentCustom: st.uiAccentCustom === true, uiAccentCustom0: st.uiAccentCustom0 ?? '#3498d6', uiAccentStylesheet: '' };
            }
            const adapted = self.hybridAdapter?.handle(channel, msg);
            if ( adapted !== undefined ) { return adapted; }
            if ( channel === 'dashboard' || channel === 'default' || channel === 'cloudWidget' ) {
                return chrome.runtime.sendMessage({ what: 'hybrid:uboPage', channel, msg }).catch(( ) => undefined);
            }
            if ( channel !== 'popupPanel' ) { return undefined; }
            const response = await background(msg);
            // The power button: the background decides the mode, uBO Lite's
            // own handler applies it (rules, content scripts, permissions).
            if ( msg.what === 'toggleTrustedStatus' && response?.hostname ) {
                await chrome.runtime.sendMessage({ what: 'setFilteringMode', hostname: response.hostname, level: response.level });
            }
            return response;
        },
    };
})();
