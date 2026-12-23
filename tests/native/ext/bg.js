// Test-only: one request/response round trip with the native host.
globalThis.nativeCall = (host, message) => new Promise(resolve => {
    const t0 = performance.now();
    try {
        chrome.runtime.sendNativeMessage(host, message, response => {
            resolve({ response: response ?? null, error: chrome.runtime.lastError?.message ?? null, ms: Math.round(performance.now() - t0) });
        });
    } catch (e) { resolve({ response: null, error: String(e), ms: Math.round(performance.now() - t0) }); }
});
// A long-lived port: several messages over one host process.
globalThis.nativeSession = (host, messages) => new Promise(resolve => {
    const got = [];
    let port;
    try { port = chrome.runtime.connectNative(host); } catch (e) { return resolve({ got, error: String(e) }); }
    port.onMessage.addListener(m => { got.push(m); if ( got.length === messages.length ) { port.disconnect(); resolve({ got, error: null }); } });
    port.onDisconnect.addListener(() => resolve({ got, error: chrome.runtime.lastError?.message ?? 'disconnected' }));
    for ( const m of messages ) { port.postMessage(m); }
});
