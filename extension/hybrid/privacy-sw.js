/*
    uBO Hybrid — the two browser settings uBlock Origin's settings pane offers:
    "Disable pre-fetching" and "Disable hyperlink auditing" (upstream:
    vAPI.browserSettings in platform/common/vapi-background.js).
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Both are off by default here (uBlock Origin switches them on by default):
    this build does not change a setting of the browser until the user asks.
    A setting made here is shown by the browser as controlled by this extension
    and goes back to the browser's own value when it is switched off here, or
    when the extension is removed.

    Upstream's third one, "Prevent WebRTC from leaking local IP addresses", is
    offered by upstream only on Firefox for Android; not here either.
*/

import { getUboSettings, onUboSettingChanged } from './settings-sw.js';

const TARGETS = {
    prefetchingDisabled: ( ) => chrome.privacy?.network?.networkPredictionEnabled,
    hyperlinkAuditingDisabled: ( ) => chrome.privacy?.websites?.hyperlinkAuditingEnabled,
};

async function apply(name, disabled) {
    const pref = TARGETS[name]?.();
    if ( pref === undefined ) { return false; }
    const current = await pref.get({});
    if ( disabled ) {
        if ( current.levelOfControl === 'controlled_by_this_extension' && current.value === false ) { return true; }
        if ( /^controll(able|ed)_by_this_extension$/.test(current.levelOfControl) === false ) { return false; }
        await pref.set({ value: false, scope: 'regular' });
    } else if ( current.levelOfControl === 'controlled_by_this_extension' ) {
        // Only take back what this extension set.
        await pref.clear({ scope: 'regular' });
    }
    return true;
}

export async function applyBrowserSettings() {
    const s = await getUboSettings();
    const out = {};
    for ( const name of Object.keys(TARGETS) ) {
        out[name] = await apply(name, s[name] === true).catch(e => { console.error('[hybrid privacy]', name, e); return false; });
    }
    return out;
}

export async function browserSettingsState() {
    const out = {};
    for ( const [ name, target ] of Object.entries(TARGETS) ) {
        const pref = target();
        out[name] = pref === undefined ? null : await pref.get({});
    }
    return out;
}

onUboSettingChanged((name, value) => {
    if ( Object.hasOwn(TARGETS, name) ) { return apply(name, value === true); }
});

// For automated tests.
globalThis.hybridPrivacy = { state: browserSettingsState, apply: applyBrowserSettings };
