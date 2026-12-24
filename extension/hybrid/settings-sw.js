/*
    uBO Hybrid — the settings of the uBlock Origin pages (popup panel and
    dashboard) that have a meaning here. One object in local storage.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.
*/

export const KEY_UBO_SETTINGS = 'hybrid.ubo.settings';

export const DEFAULT_UBO_SETTINGS = {
    // Popup panel
    popupPanelSections: 0b1111,
    firewallPaneMinimized: true,
    // uBlock Origin's default is false; here the firewall pane is part of what the build offers.
    advancedUserEnabled: true,
    tooltipsDisabled: false,
    colorBlindFriendly: false,
    // Appearance
    uiTheme: 'auto',
    uiAccentCustom: false,
    uiAccentCustom0: '#3498d6',
    // "Make use of context menu where appropriate"
    contextMenuEnabled: true,
    // Browser settings. uBlock Origin's default for both is true; see privacy-sw.js.
    prefetchingDisabled: false,
    hyperlinkAuditingDisabled: false,
    // "Block media elements larger than" (KB)
    largeMediaSize: 50,
    // Bookkeeping shown on the settings pane
    lastBackupFile: '', lastBackupTime: 0, lastRestoreFile: '', lastRestoreTime: 0,
};

const listeners = new Set();

export async function getUboSettings() {
    return { ...DEFAULT_UBO_SETTINGS, ...((await chrome.storage.local.get(KEY_UBO_SETTINGS))[KEY_UBO_SETTINGS] ?? {}) };
}

// One change at a time: each reads the whole object, changes one member and writes it back.
let writing = Promise.resolve();

export function setUboSetting(name, value) {
    if ( Object.hasOwn(DEFAULT_UBO_SETTINGS, name) === false ) { return Promise.resolve(false); }
    if ( typeof value !== typeof DEFAULT_UBO_SETTINGS[name] ) { return Promise.resolve(false); }
    const job = writing.then(async ( ) => {
        const s = await getUboSettings();
        if ( s[name] === value ) { return true; }
        s[name] = value;
        await chrome.storage.local.set({ [KEY_UBO_SETTINGS]: s });
        for ( const fn of listeners ) { try { await fn(name, value); } catch (e) { console.error('[hybrid settings]', e); } }
        return true;
    });
    writing = job.catch(( ) => {});
    return job;
}

export function onUboSettingChanged(fn) { listeners.add(fn); }

// Settles when the changes asked for so far are stored and their listeners have run.
export const uboSettingsSettled = ( ) => writing;
