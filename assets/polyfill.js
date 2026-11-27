// --- CHROME EXTENSION API POLYFILL FOR WEBVIEW (Hardened) ---
if (!window.chrome) {
    window.chrome = {};
}

function safeJsonParse(raw) {
    if (!raw) return undefined;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return undefined;
    }
}

function readMockStorage(prefix, keys) {
    const result = {};
    if (Array.isArray(keys)) {
        keys.forEach(k => {
            const parsed = safeJsonParse(localStorage.getItem(prefix + k));
            if (parsed !== undefined) result[k] = parsed;
        });
    } else if (typeof keys === 'string') {
        const parsed = safeJsonParse(localStorage.getItem(prefix + keys));
        if (parsed !== undefined) result[keys] = parsed;
    }
    return result;
}

window.chrome.storage = {
    sync: {
        get: function(keys, callback) {
            const result = readMockStorage('ext_sync_', keys);
            if (callback) callback(result);
        },
        set: function(items, callback) {
            for (const key in items) {
                if (Object.prototype.hasOwnProperty.call(items, key)) {
                    localStorage.setItem('ext_sync_' + key, JSON.stringify(items[key]));
                }
            }
            if (callback) callback();
        }
    },
    local: {
        get: function(keys, callback) {
            const result = readMockStorage('ext_local_', keys);
            if (callback) callback(result);
        },
        set: function(items, callback) {
            for (const key in items) {
                if (Object.prototype.hasOwnProperty.call(items, key)) {
                    localStorage.setItem('ext_local_' + key, JSON.stringify(items[key]));
                }
            }
            if (callback) callback();
        }
    }
};

window._messageListeners = [];
window.chrome.runtime = {
    onMessage: {
        addListener: function(callback) {
            window._messageListeners.push(callback);
        }
    },
    sendMessage: function(msg) {
        console.log("Message sent from ContentJS:", msg);
    }
};

window.dispatchFlutterMessage = function(msg) {
    window._messageListeners.forEach(cb => {
        cb(msg, {}, () => {});
    });
};
