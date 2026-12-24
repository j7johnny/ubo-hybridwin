/*
    uBO Hybrid — background side of the uBlock Origin dashboard pages.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    The dashboard pages are uBlock Origin's own, unmodified (see
    tools/transform-hybrid.mjs). This module answers their messages in the
    shape uBlock Origin's background answers them, backed by what this
    extension has. What has no counterpart is hidden in the pages by style
    (hybrid/ubo/hybrid-dashboard.css) rather than left without effect.
*/

import publicSuffixList from './engine/lib/publicsuffixlist/publicsuffixlist.js';
import { getFilteringModeDetails, setFilteringModeDetails } from '../js/mode-manager.js';
import { registerContentScripts } from '../js/scripting-manager.js';
import { registerUserScripts } from '../js/compiled-filters.js';
import { dynStore } from './dynrules-sw.js';
import { loadPSL } from './pagestore-sw.js';
import { applyBrowserSettings, reconcileBrowserSettings } from './privacy-sw.js';
import { DEFAULT_UBO_SETTINGS, KEY_UBO_SETTINGS, getUboSettings, setUboSetting } from './settings-sw.js';

// Any plain hostname, single-label ones included (an intranet name). IPv6
// literals are left out: uBO Lite cannot express them as match patterns.
const isHostname = s => /^(?:[a-z0-9_-]+\.)*[a-z0-9_-]+$/.test(s);
const toASCII = hn => { try { return new URL(`http://${hn}/`).hostname; } catch { return ''; } };

const SETTING_TO_SWITCH = {
    noCosmeticFiltering: 'no-cosmetic-filtering', noLargeMedia: 'no-large-media', noRemoteFonts: 'no-remote-fonts',
    noScripting: 'no-scripting', noCSPReports: 'no-csp-reports',
};

const handlers = {
    readyToFilter: async ( ) => true,
    dashboardConfig: async ( ) => ({ noDashboard: false }),
    getAppData: async ( ) => {
        const m = chrome.runtime.getManifest();
        return { name: m.name, version: m.version, canBenchmark: false };
    },

    // ---- My rules ------------------------------------------------------------
    async getRules() {
        await loadPSL();
        const { session, permanent } = await dynStore.sets();
        return {
            permanentRules: [ ...permanent.firewall.toArray(), ...permanent.urlFiltering.toArray(), ...permanent.switches.toArray() ],
            sessionRules: [ ...session.firewall.toArray(), ...session.urlFiltering.toArray(), ...session.switches.toArray() ],
            pslSelfie: publicSuffixList.toSelfie?.(),
        };
    },
    // As upstream's modifyRuleset().
    async modifyRuleset(details) {
        const split = text => new Set(String(text ?? '').trim().split(/\s*[\n\r]+\s*/).filter(r => r !== ''));
        await dynStore.edit(sets => {
            const { firewall, switches, urlFiltering } = details.permanent ? sets.permanent : sets.session;
            for ( const rule of split(details.toRemove) ) {
                const parts = rule.split(/\s+/);
                if ( firewall.removeFromRuleParts(parts) === false && urlFiltering.removeFromRuleParts(parts) === false ) { switches.removeFromRuleParts(parts); }
            }
            for ( const rule of split(details.toAdd) ) {
                const parts = rule.split(/\s+/);
                if ( firewall.addFromRuleParts(parts) === false && urlFiltering.addFromRuleParts(parts) === false ) { switches.addFromRuleParts(parts); }
            }
        });
        return handlers.getRules();    // the pane re-renders from this, as upstream
    },

    // ---- Trusted sites -------------------------------------------------------
    // The list is uBO Lite's set of hostnames with no filtering.
    async getWhitelist() {
        const details = await getFilteringModeDetails();
        return {
            whitelist: [ ...details.none ].filter(h => h !== 'all-urls' && h !== '*').sort(),
            whitelistDefault: [],
        };
    },
    async setWhitelist(request) {
        const wanted = new Set();
        for ( const raw of String(request.whitelist ?? '').split('\n') ) {
            const line = raw.replace(/#.*$/, '').trim().toLowerCase();
            // Only bare hostnames: no scheme, path, wildcard or regular expression.
            if ( line === '' || /^[\p{L}\p{N}_.-]+$/u.test(line) === false ) { continue; }
            const hn = toASCII(line);
            // uBlock Origin's own directives for non-web schemes are not hostnames.
            if ( hn === '' || isHostname(hn) === false || /-scheme$/.test(hn) || hn === 'behind-the-scene' ) { continue; }
            wanted.add(hn);
        }
        const details = await getFilteringModeDetails();
        const keepAll = [ ...details.none ].filter(h => h === 'all-urls' || h === '*');
        const none = new Set([ ...keepAll, ...wanted ]);
        // A hostname newly trusted leaves whatever other mode it had.
        for ( const key of [ 'basic', 'optimal', 'complete' ] ) {
            for ( const hn of wanted ) { details[key].delete(hn); }
        }
        await setFilteringModeDetails({ ...details, none });
        await Promise.all([ registerContentScripts(), registerUserScripts() ]);
    },

    // ---- Settings -------------------------------------------------------------
    // Without a name: every setting, as uBlock Origin's settings pane expects.
    // The "default behavior" settings are the per-site switches set for "*".
    async userSettings(request) {
        if ( typeof request.name === 'string' && request.value !== undefined ) {
            const sw = SETTING_TO_SWITCH[request.name];
            if ( sw !== undefined ) {
                await dynStore.edit(({ session, permanent }) => {
                    for ( const set of [ session, permanent ] ) { set.switches.toggle(sw, '*', request.value ? 1 : 0); }
                });
            } else {
                await setUboSetting(request.name, request.value);
            }
        }
        await reconcileBrowserSettings();
        const s = await getUboSettings();
        const { permanent } = await dynStore.sets();
        const out = {
            advancedUserEnabled: s.advancedUserEnabled,
            colorBlindFriendly: s.colorBlindFriendly,
            tooltipsDisabled: s.tooltipsDisabled,
            uiTheme: s.uiTheme, uiAccentCustom: s.uiAccentCustom, uiAccentCustom0: s.uiAccentCustom0,
            largeMediaSize: s.largeMediaSize,
            contextMenuEnabled: s.contextMenuEnabled,
            prefetchingDisabled: s.prefetchingDisabled, hyperlinkAuditingDisabled: s.hyperlinkAuditingDisabled,
            // No counterpart in this build (the rows are hidden):
            collapseBlocked: false, cloudStorageEnabled: false,
            webrtcIPAddressHidden: false,
            cnameUncloakEnabled: undefined, canLeakLocalIPAddresses: false,
        };
        for ( const [ setting, sw ] of Object.entries(SETTING_TO_SWITCH) ) { out[setting] = permanent.switches.evaluate(sw, '*') === 1; }
        return out;
    },
    async getLocalData() {
        const s = await getUboSettings();
        return {
            storageUsed: await chrome.storage.local.getBytesInUse(null),
            lastBackupFile: s.lastBackupFile, lastBackupTime: s.lastBackupTime,
            lastRestoreFile: s.lastRestoreFile, lastRestoreTime: s.lastRestoreTime,
            cloudStorageSupported: false,
            privacySettingsSupported: chrome.privacy !== undefined,
        };
    },
    // The part of a backup this module owns, under the names uBlock Origin's
    // backup files use, so that a file from either can be read by the other
    // for what both understand.
    async backupData() {
        const { permanent } = await dynStore.sets();
        const s = await getUboSettings();
        const m = chrome.runtime.getManifest();
        const userSettings = await handlers.userSettings({});
        delete userSettings.cnameUncloakEnabled;
        return {
            timeStamp: Date.now(),
            version: m.version,
            app: m.name,
            userSettings,
            whitelist: (await handlers.getWhitelist()).whitelist,
            dynamicFilteringString: permanent.firewall.toString(),
            urlFilteringString: permanent.urlFiltering.toString(),
            hostnameSwitchesString: permanent.switches.toString(),
            hybrid: { filteringModes: await getFilteringModeDetails(true), popupPanelSections: s.popupPanelSections, firewallPaneMinimized: s.firewallPaneMinimized },
        };
    },
    async backupDone(request) {
        await setUboSetting('lastBackupFile', String(request.filename ?? ''));
        await setUboSetting('lastBackupTime', Date.now());
        return handlers.getLocalData();
    },
    // Applies what this module owns from a backup made here or by uBlock Origin.
    async restoreData(request) {
        const data = request.userData ?? {};
        const report = { rules: 0, switches: 0, trusted: 0, settings: 0 };
        const rulesText = [ data.dynamicFilteringString, data.urlFilteringString, data.hostnameSwitchesString ].filter(t => typeof t === 'string' && t.trim() !== '').join('\n');
        const r = await dynStore.setRules(rulesText);
        const { permanent } = await dynStore.sets();
        report.rules = permanent.firewall.toArray().length;
        report.switches = permanent.switches.toArray().length;
        report.urlRules = permanent.urlFiltering.toArray().length;
        report.unsupportedRules = r.unsupported.length;
        const whitelist = Array.isArray(data.whitelist) ? data.whitelist.join('\n') : typeof data.netWhitelist === 'string' ? data.netWhitelist : '';
        const modes = data.hybrid?.filteringModes;
        const validModes = modes instanceof Object && [ 'none', 'basic', 'optimal', 'complete' ].every(k => Array.isArray(modes[k]) && modes[k].every(h => typeof h === 'string' && (h === 'all-urls' || isHostname(h))));
        if ( validModes ) {
            await setFilteringModeDetails({ none: new Set(modes.none), basic: new Set(modes.basic), optimal: new Set(modes.optimal), complete: new Set(modes.complete) });
            await Promise.all([ registerContentScripts(), registerUserScripts() ]);
        } else {
            await handlers.setWhitelist({ whitelist });
        }
        report.trusted = (await handlers.getWhitelist()).whitelist.length;
        report.trustedSkipped = whitelist.split('\n').map(l => l.replace(/#.*$/, '').trim()).filter(l => l !== '').length - report.trusted;
        const us = data.userSettings ?? {};
        for ( const name of [ 'advancedUserEnabled', 'colorBlindFriendly', 'tooltipsDisabled', 'uiTheme', 'uiAccentCustom', 'uiAccentCustom0', 'largeMediaSize', 'contextMenuEnabled' ] ) {
            if ( us[name] !== undefined && await setUboSetting(name, us[name]) ) { report.settings += 1; }
        }
        // The two settings that change the browser: taken from a backup this
        // build made. uBlock Origin has them on unless the user switched them
        // off, so its backups nearly always say "on"; restoring one does not
        // change the browser, and the report says so.
        const fromThisBuild = data.hybrid instanceof Object;
        report.browserSettingsLeft = [];
        for ( const name of [ 'prefetchingDisabled', 'hyperlinkAuditingDisabled' ] ) {
            if ( typeof us[name] !== 'boolean' ) { continue; }
            if ( fromThisBuild ) {
                if ( await setUboSetting(name, us[name]) ) { report.settings += 1; }
            } else if ( us[name] === true && (await getUboSettings())[name] !== true ) {
                report.browserSettingsLeft.push(name);
            }
        }
        for ( const name of [ 'popupPanelSections', 'firewallPaneMinimized' ] ) {
            if ( data.hybrid?.[name] !== undefined ) { await setUboSetting(name, data.hybrid[name]); }
        }
        await setUboSetting('lastRestoreFile', String(request.file ?? ''));
        await setUboSetting('lastRestoreTime', Date.now());
        return report;
    },
    async resetData() {
        await dynStore.setRules('');
        // Every site back to the default mode (Complete in this build): no trusted
        // sites, no per-site modes.
        await setFilteringModeDetails({ none: new Set(), basic: new Set(), optimal: new Set(), complete: new Set([ 'all-urls' ]) });
        await Promise.all([ registerContentScripts(), registerUserScripts() ]);
        await chrome.storage.local.remove([ KEY_UBO_SETTINGS, 'hybrid.popup.prevMode', 'hybrid.notes', 'hybrid.ui.popup' ]);
        // The settings were removed without going through setUboSetting(): bring what follows them in line.
        await applyBrowserSettings();
        await globalThis.hybridCommands?.buildMenu();
        return { defaults: DEFAULT_UBO_SETTINGS };
    },

    // ---- Cloud storage: not available ---------------------------------------
    cloudGetOptions: async ( ) => ({ enabled: false, cloudStorageSupported: false }),
    cloudSetOptions: async ( ) => ({ enabled: false, cloudStorageSupported: false }),
    cloudUsed: async ( ) => undefined,
    cloudPull: async ( ) => undefined,
    cloudPush: async ( ) => undefined,

    // ---- channel 'default' ---------------------------------------------------
    async gotoURL(request) {
        const target = String(request.details?.url ?? '');
        if ( /^https:\/\//.test(target) ) { await chrome.tabs.create({ url: target }); }
    },
};

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( request?.what !== 'hybrid:uboPage' ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = Object.hasOwn(handlers, request.msg?.what ?? '') ? handlers[request.msg.what] : undefined;
    if ( typeof fn !== 'function' ) { console.warn('[hybrid dashboard] no handler for', request.channel, request.msg?.what); callback(undefined); return; }
    fn(request.msg).then(callback, e => { console.error('[hybrid dashboard]', request.msg.what, e); callback(undefined); });
    return true;
});

export { handlers as dashboardHandlers };

// For automated tests.
globalThis.hybridDashboard = { handle: msg => handlers[msg.what](msg), names: ( ) => Object.keys(handlers) };
