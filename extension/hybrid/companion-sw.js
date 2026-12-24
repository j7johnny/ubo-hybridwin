/*
    uBO Hybrid — link to the optional Windows companion, service worker side.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    The companion is a small local program that Chrome starts through Native
    Messaging. It shows the notification-area icon, replaces the extension's
    files when the user applies an update, and opens the comparison browsers.
    Without it the extension works as before; every function here then
    reports "unavailable" and nothing else changes.

    Nothing in this file downloads anything: update checks are made by the
    companion, to the project's GitHub releases only. (Filter lists the user
    chose to follow are fetched elsewhere, by uBO Lite's own code.)
*/

const HOST = 'io.github.j7johnny.ubo_hybrid';
const KEY = 'hybrid.companion';
const ALARM = 'hybrid-update-check';
const DEFAULTS = { enabled: true, autoCheck: true };

let port = null;
let nextId = 1;
const pending = new Map();
let settings = { ...DEFAULTS };
const state = { status: 'idle', error: null, hello: null, update: null, justUpdated: null };
let connecting = null;

const manifestVersion = chrome.runtime.getManifest().version;

async function load() {
    const stored = (await chrome.storage.local.get(KEY))[KEY] ?? {};
    settings = { ...DEFAULTS, ...(stored.settings ?? {}) };
    state.update = stored.update ?? null;
    state.justUpdated = stored.justUpdated ?? null;
    // An update result for a version we already run is no longer news.
    if ( state.update && state.update.latest === manifestVersion ) { state.update.available = false; }
}
const save = ( ) => chrome.storage.local.set({ [KEY]: { settings, update: state.update, justUpdated: state.justUpdated } });
const ready = load();

function call(cmd, args = {}, timeoutMs = 180000) {
    if ( port === null ) { return Promise.reject(new Error('companion is not connected')); }
    const id = nextId++;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(( ) => { pending.delete(id); reject(new Error('companion did not answer')); }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        try { port.postMessage({ id, cmd, ...args }); } catch (e) { clearTimeout(timer); pending.delete(id); reject(e); }
    });
}

function onMessage(msg) {
    if ( msg?.id !== undefined && pending.has(msg.id) ) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(p.timer);
        p.resolve(msg);
        return;
    }
    if ( msg?.event === 'openSettings' ) {
        chrome.tabs.create({ url: chrome.runtime.getURL('hybrid/ubo/dashboard.html#../diag.html') });
    } else if ( msg?.event === 'checkUpdate' ) {
        api.checkUpdate().then(( ) => chrome.tabs.create({ url: chrome.runtime.getURL('hybrid/ubo/dashboard.html#../diag.html') }), ( ) => {});
    }
}

function onDisconnect() {
    const message = chrome.runtime.lastError?.message ?? null;
    port = null;
    for ( const p of pending.values() ) { clearTimeout(p.timer); p.reject(new Error('companion disconnected')); }
    pending.clear();
    state.hello = null;
    state.status = settings.enabled ? 'unavailable' : 'disabled';
    state.error = message;
}

function connect() {
    if ( port !== null ) { return Promise.resolve(state); }
    if ( connecting ) { return connecting; }
    connecting = (async ( ) => {
        await ready;
        if ( settings.enabled === false ) { state.status = 'disabled'; return state; }
        if ( typeof chrome.runtime.connectNative !== 'function' ) { state.status = 'unavailable'; state.error = 'nativeMessaging permission missing'; return state; }
        state.status = 'connecting';
        state.error = null;
        try {
            port = chrome.runtime.connectNative(HOST);
        } catch (e) {
            port = null; state.status = 'unavailable'; state.error = String(e?.message ?? e);
            return state;
        }
        port.onMessage.addListener(onMessage);
        port.onDisconnect.addListener(onDisconnect);
        try {
            const hello = await call('hello', {}, 8000);
            state.hello = hello;
            state.status = 'connected';
            tellTray();
        } catch (e) {
            if ( port !== null ) { try { port.disconnect(); } catch { /* already gone */ } onDisconnect(); }
            state.error ??= String(e?.message ?? e);
        }
        return state;
    })().finally(( ) => { connecting = null; });
    return connecting;
}

function tellTray() {
    if ( port === null ) { return; }
    const text = state.update?.available ? `update ${state.update.latest} available` : '';
    call('setStatus', { state: state.update?.available ? 'attention' : 'running', text }, 5000).catch(( ) => {});
}

const api = {
    async getState() {
        await ready;
        if ( state.status === 'idle' ) { await connect(); }
        return { ...state, settings, extensionVersion: manifestVersion, connected: port !== null };
    },
    async setSettings(next) {
        await ready;
        settings = { ...settings, ...Object.fromEntries(Object.entries(next ?? {}).filter(([ k, v ]) => k in DEFAULTS && typeof v === 'boolean')) };
        await save();
        if ( settings.enabled === false && port !== null ) { try { port.disconnect(); } catch { /* already gone */ } onDisconnect(); }
        if ( settings.enabled && port === null ) { await connect(); }
        return api.getState();
    },
    async reconnect() {
        await ready;
        state.status = 'idle';
        await connect();
        return api.getState();
    },
    async checkUpdate() {
        await connect();
        const r = await call('checkUpdate', {}, 60000);
        if ( r.ok !== true ) { throw new Error(r.error ?? 'update check failed'); }
        state.update = { current: r.current, latest: r.latest, available: r.available === true, companionTooOld: r.companionTooOld === true, listsDate: r.listsDate ?? null, releasePage: r.releasePage ?? null, checkedAt: r.checkedAt };
        await save();
        tellTray();
        return state.update;
    },
    // Replaces the extension's files on disk, then reloads the extension so
    // the browser reads them (measured: Chrome re-indexes rulesets on reload).
    async applyUpdate() {
        await connect();
        const r = await call('applyUpdate', {}, 300000);
        if ( r.ok !== true ) { throw new Error(r.error ?? 'update failed'); }
        // Also when nothing was copied this time but the files on disk are not the
        // version that is running: an earlier update whose reply never arrived.
        if ( r.applied || (typeof r.version === 'string' && r.version !== manifestVersion) ) {
            state.justUpdated = { from: r.from ?? manifestVersion, to: r.version, at: new Date().toISOString() };
            state.update = null;
            await save();
            setTimeout(( ) => chrome.runtime.reload(), 400);
            return { ...r, applied: true };
        }
        return r;
    },
    async rollback() {
        await connect();
        const r = await call('rollback', {}, 300000);
        if ( r.ok !== true ) { throw new Error(r.error ?? 'rollback failed'); }
        state.justUpdated = { from: r.from, to: r.version, at: new Date().toISOString(), rollback: true };
        state.update = null;
        await save();
        setTimeout(( ) => chrome.runtime.reload(), 400);
        return r;
    },
    async compare({ target, url, dryRun = false } = {}) {
        await connect();
        const r = await call('compare', { target, url: typeof url === 'string' && /^https?:\/\//.test(url) ? url : '', dryRun }, 20000);
        if ( r.ok !== true ) { throw new Error(r.error ?? 'could not start the comparison browser'); }
        return r;
    },
};

chrome.alarms.onAlarm.addListener(alarm => {
    if ( alarm.name !== ALARM ) { return; }
    ready.then(( ) => {
        if ( settings.enabled && settings.autoCheck ) { return api.checkUpdate(); }
    }).catch(( ) => {});
});
chrome.alarms.get(ALARM).then(existing => {
    if ( existing === undefined ) { chrome.alarms.create(ALARM, { delayInMinutes: 10, periodInMinutes: 24 * 60 }); }
});

chrome.runtime.onMessage.addListener((request, sender, callback) => {
    if ( typeof request?.what !== 'string' || request.what.startsWith('hybrid:companion:') === false ) { return; }
    const own = chrome.runtime.getURL('').slice(0, -1);
    if ( sender.id !== chrome.runtime.id || sender.origin !== own ) { return; }
    const fn = api[request.what.slice('hybrid:companion:'.length)];
    if ( typeof fn !== 'function' ) { return; }
    fn(request.arg).then(callback, e => callback({ error: String(e?.message ?? e) }));
    return true;
});

// Connect when the service worker starts: the open port is what keeps the
// notification-area icon visible while the browser runs.
connect();

// For automated tests driving the service worker directly.
globalThis.hybridCompanion = api;
