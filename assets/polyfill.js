// --- CHROME EXTENSION API POLYFILL FOR WEBVIEW ---
if (!window.chrome) {
    window.chrome = {};
}

// 1. Giả lập Storage (Lưu vào localStorage của trình duyệt trên điện thoại)
window.chrome.storage = {
    sync: {
        get: function(keys, callback) {
            let result = {};
            if (Array.isArray(keys)) {
                keys.forEach(k => {
                    const val = localStorage.getItem('ext_sync_' + k);
                    if (val) result[k] = JSON.parse(val);
                });
            } else if (typeof keys === 'string') { // Single key (ít dùng trong code cũ nhưng cover luôn)
                 const val = localStorage.getItem('ext_sync_' + keys);
                 if (val) result[keys] = JSON.parse(val);
            }
            // Code bạn dùng callback(data)
            if (callback) callback(result);
        },
        set: function(items, callback) {
            for (let key in items) {
                localStorage.setItem('ext_sync_' + key, JSON.stringify(items[key]));
            }
            if (callback) callback();
        }
    },
    local: {
        get: function(keys, callback) {
            let result = {};
            if (Array.isArray(keys)) {
                keys.forEach(k => {
                    const val = localStorage.getItem('ext_local_' + k);
                    if (val) result[k] = JSON.parse(val);
                });
            }
            if (callback) callback(result);
        },
        set: function(items, callback) {
            for (let key in items) {
                localStorage.setItem('ext_local_' + key, JSON.stringify(items[key]));
            }
            if (callback) callback();
        }
    }
};

// 2. Giả lập Runtime Messaging (Để nhận lệnh từ giao diện Flutter)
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

// Hàm này để Flutter gọi vào
window.dispatchFlutterMessage = function(msg) {
    console.log("Flutter sent message:", msg);
    window._messageListeners.forEach(cb => {
        // cb(msg, sender, sendResponse)
        cb(msg, {}, () => {});
    });
};
