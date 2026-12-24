// uBO Hybrid: the one thing upstream's noscript-spoof.js expects from its environment.
self.vAPI ??= {};
self.vAPI.sessionId ??= `h${Math.random().toString(36).slice(2, 14)}`;
