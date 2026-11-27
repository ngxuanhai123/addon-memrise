// Load dữ liệu cũ
chrome.storage.sync.get(['workerUrl'], (data) => {
    if (data.workerUrl) document.getElementById('url').value = data.workerUrl;
});

// Load trạng thái Bật/Tắt
chrome.storage.local.get(['isActive'], (data) => {
    document.getElementById('activeToggle').checked = data.isActive !== false;
});

// Xử lý khi gạt nút Bật/Tắt
document.getElementById('activeToggle').addEventListener('change', (e) => {
    const isActive = e.target.checked;
    chrome.storage.local.set({ isActive: isActive });
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, {action: "toggleActive", state: isActive});
    });
});

function isValidHttpsUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        return parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

// Lưu URL
document.getElementById('saveBtn').addEventListener('click', () => {
    const url = document.getElementById('url').value.trim();
    if (!url || !isValidHttpsUrl(url)) {
        alert("Vui lòng nhập URL HTTPS hợp lệ (ví dụ: https://...)!");
        return;
    }
    
    chrome.storage.sync.set({ workerUrl: url }, () => {
        const btn = document.getElementById('saveBtn');
        btn.innerText = "Đã lưu! ✅";
        setTimeout(() => btn.innerText = "💾 Lưu Cấu Hình", 1500);
        chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
            if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, {action: "updateUrl", url: url});
        });
    });
});

// Bật chế độ Pick
document.getElementById('pickBtn').addEventListener('click', () => {
    const isActive = document.getElementById('activeToggle').checked;
    if (!isActive) {
        alert("Vui lòng BẬT extension trước khi chỉ điểm.");
        return;
    }
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        if (tabs[0]) {
            chrome.tabs.sendMessage(tabs[0].id, {action: "togglePick", state: true});
            window.close(); 
        }
    });
});