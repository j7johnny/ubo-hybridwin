/*
    uBO Hybrid — stands in for uBlock Origin's vapi-client.js in the popup.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    uBlock Origin's popup script talks to its background through
    vAPI.messaging. Here those messages go to this extension's service worker
    (hybrid/popup-sw.js), which answers in the same shape.
*/
'use strict';

self.browser ??= self.chrome;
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
            if ( channel === 'dom' ) { return msg?.what === 'uiStyles' ? { uiTheme: 'auto', uiAccentCustom: false } : undefined; }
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
