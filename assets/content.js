// content.js
let isPickingMode = false;
let pickingStep = 0;
let savedConfigs = {}; 
let workerUrl = "";
let lastTranslatedKey = "";
let isExtensionActive = true;
let tempElementSelector = null; 
let currentUrlPath = window.location.pathname;
let translateRequestSeq = 0;

function isValidHttpsUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        return parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

function escapeHtmlSafe(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeOverlayHtml(raw) {
    const doc = new DOMParser().parseFromString(String(raw || '').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>'), 'text/html');
    const out = [];
    const allowTags = new Set(['b', 'strong', 'br', 'small', 'i', 'em']);
    const cleanNode = (node) => {
        if (node.nodeType === 3) return escapeHtmlSafe(node.textContent);
        if (node.nodeType !== 1) return '';
        const tag = node.tagName.toLowerCase();
        const inner = Array.from(node.childNodes).map(cleanNode).join('');
        if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'svg') return '';
        if (tag === 'br') return '<br>';
        if (allowTags.has(tag)) return `<${tag}>${inner}</${tag}>`;
        return inner;
    };
    Array.from(doc.body.childNodes).forEach(n => out.push(cleanNode(n)));
    return out.join('');
}

// Lưu trữ kích thước/vị trí cửa sổ để khôi phục chính xác
let cachedWinPos = { left: '30px', top: '30px', width: '320px', height: 'auto' };

// --- 1. KHỞI TẠO ---
console.log("[Memrise Helper] Script Loaded V3.5 (Auto Hide/Show)");

chrome.storage.sync.get(['workerUrl'], (data) => {
    if (data.workerUrl) workerUrl = data.workerUrl;
});

chrome.storage.local.get(['savedConfigs', 'isActive', 'winPos'], (data) => {
    if (data.savedConfigs) {
        savedConfigs = data.savedConfigs;
        // Migration data cũ
        for (let key in savedConfigs) {
            if (!Array.isArray(savedConfigs[key])) {
                savedConfigs[key] = savedConfigs[key] ? [savedConfigs[key]] : [];
            }
        }
    }
    
    // Cập nhật vị trí đã lưu vào biến cache
    if (data.winPos) cachedWinPos = data.winPos;

    isExtensionActive = data.isActive !== false;
    createOverlay(cachedWinPos);
    
    // Mặc định ẩn khi mới load để tránh hiện khung trống
    toggleOverlayDisplay(false);

    setTimeout(tryTranslate, 1000);
});

// --- 2. UTILS ---
function getCurrentContextKey() {
    return window.location.pathname;
}

function getElementText(el) {
    if (!el) return "";
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        return el.value.trim() || el.getAttribute('placeholder') || "";
    }
    return el.innerText.trim() || el.textContent.trim();
}

function isElementVisible(el) {
    if (!el) return false;
    if (el.offsetParent !== null) return true; 
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

// Hàm tìm phần tử tốt nhất (Fix lỗi nhận dạng lung tung)
async function findBestElement(selector, maxRetries = 5, interval = 200) {
    let retries = 0;
    return new Promise((resolve) => {
        const check = () => {
            let allElements;
            try {
                allElements = document.querySelectorAll(selector);
            } catch (_) {
                resolve(null);
                return;
            }
            if (allElements.length === 0) {
                if (retries < maxRetries) {
                    retries++;
                    setTimeout(check, interval);
                } else {
                    resolve(null);
                }
                return;
            }

            // Ưu tiên 1: Đang hiện + Có chữ
            for (let el of allElements) {
                if (isElementVisible(el)) {
                    const text = getElementText(el);
                    if (text.length > 0) return resolve(el);
                }
            }

            // Ưu tiên 2: Đang hiện (chờ load chữ)
            for (let el of allElements) {
                if (isElementVisible(el)) return resolve(el);
            }

            if (retries < maxRetries) {
                retries++;
                setTimeout(check, interval);
            } else {
                resolve(null);
            }
        };
        check();
    });
}

// --- 3. MESSAGING ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "toggleActive") {
        isExtensionActive = msg.state;
        if (isExtensionActive) {
            tryTranslate();
        } else {
            toggleOverlayDisplay(false); // Tắt thì ẩn luôn
        }
    }
    if (msg.action === "togglePick") {
        if (!isExtensionActive) return;
        isPickingMode = msg.state;
        pickingStep = isPickingMode ? 1 : 0;
        
        if (isPickingMode) {
            showNotification("CHẾ ĐỘ CHỈ ĐIỂM: Click vào từ/câu hỏi.");
            document.body.style.cursor = "crosshair";
            toggleOverlayDisplay(true); // Khi pick thì hiện lên để thấy
        } else {
            removePickerMenu();
            document.body.style.cursor = "default";
        }
    }
    if (msg.action === "updateUrl") {
        workerUrl = msg.url;
        updateOverlayContent("Đã cập nhật URL API.");
        toggleOverlayDisplay(true);
    }
});

// Hàm quản lý Ẩn/Hiện thông minh
function toggleOverlayDisplay(shouldShow) {
    const overlay = document.getElementById('memrise-helper-overlay');
    if (!overlay) return;

    if (shouldShow) {
        if (overlay.classList.contains('hidden')) {
            overlay.classList.remove('hidden');
            // Khôi phục kích thước từ cache
            if (cachedWinPos.width) overlay.style.width = cachedWinPos.width;
            if (cachedWinPos.height) overlay.style.height = cachedWinPos.height;
        }
    } else {
        if (!overlay.classList.contains('hidden')) {
            overlay.classList.add('hidden');
        }
    }
}

// --- 4. PICKING LOGIC (CORE FIX) ---
document.addEventListener('click', (e) => {
    if (!isExtensionActive || !isPickingMode) return;
    if (document.getElementById('memrise-picker-menu') && e.target.closest('#memrise-picker-menu')) return;

    e.preventDefault();
    e.stopPropagation();

    const targetEl = e.target;
    // Highlight màu khác để biết đang pick
    highlightElement(targetEl, '#d63031'); 
    
    const selector = generateSmartSelector(targetEl);
    console.log("[Picker] Generated Selector:", selector);

    if (pickingStep === 1) {
        tempElementSelector = selector;
        showPickerMenu(e.clientX, e.clientY);
    } else if (pickingStep === 2) {
        saveConfig({ type: 'pair', s1: tempElementSelector, s2: selector });
        finishPicking();
    }
}, true);

// === THUẬT TOÁN TẠO SELECTOR THÔNG MINH ===
function generateSmartSelector(el) {
    const esc = (s) => (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&');
    if (el.getAttribute('data-testid')) {
        return `[data-testid="${esc(el.getAttribute('data-testid'))}"]`;
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (el.getAttribute('placeholder')) return `${el.tagName}[placeholder="${esc(el.getAttribute('placeholder'))}"]`;
    }
    let validClass = "";
    if (el.className && typeof el.className === 'string') {
        const classes = el.className.split(/\s+/).filter(c => {
            if (c.length < 3) return false;
            if (/\d/.test(c)) return false; 
            if (/^sc-/.test(c)) return false; 
            if (['active', 'selected', 'hover', 'focus', 'ng-binding', 'ng-scope'].some(bad => c.includes(bad))) return false;
            return true;
        });
        if (classes.length > 0) validClass = "." + classes.map(esc).join('.');
    }
    if (validClass) return `${el.tagName.toLowerCase()}${validClass}`;

    if (el.parentElement) {
        const parent = el.parentElement;
        if (parent.getAttribute('data-testid')) {
            return `[data-testid="${esc(parent.getAttribute('data-testid'))}"] > ${el.tagName.toLowerCase()}`;
        }
        if (parent.className && typeof parent.className === 'string' && !/\d/.test(parent.className)) {
             const parentClass = parent.className.split(' ')[0];
             if (parentClass && parentClass.length > 3) {
                 return `.${esc(parentClass)} > ${el.tagName.toLowerCase()}`;
             }
        }
    }
    return el.tagName.toLowerCase();
}

function showPickerMenu(x, y) {
    removePickerMenu();
    const menu = document.createElement('div');
    menu.id = 'memrise-picker-menu';
    menu.className = 'memrise-picker-menu';
    
    const posX = Math.min(x, window.innerWidth - 220);
    const posY = Math.min(y + 10, window.innerHeight - 150);
    
    menu.style.top = posY + 'px';
    menu.style.left = posX + 'px';

    menu.innerHTML = `
        <div id="picker-selector-label" style="margin-bottom:5px; color:#bdc3c7; font-size:11px;"></div>
        <button id="btn-pick-single" class="memrise-picker-btn">✅ Lưu (Chế độ này)</button>
        <button id="btn-pick-pair" class="memrise-picker-btn secondary">🔗 Chọn thêm câu phụ</button>
        <button id="btn-pick-cancel" class="memrise-picker-btn secondary" style="background:#d63031">❌ Hủy</button>
    `;
    menu.querySelector('#picker-selector-label').textContent = `Selector: ${String(tempElementSelector || '').substring(0, 20)}...`;

    document.body.appendChild(menu);

    document.getElementById('btn-pick-single').addEventListener('click', () => {
        saveConfig({ type: 'single', s1: tempElementSelector });
        finishPicking();
    });
    document.getElementById('btn-pick-pair').addEventListener('click', () => {
        showNotification("Bước 2: Click vào phần tử phụ");
        pickingStep = 2;
        removePickerMenu();
    });
    document.getElementById('btn-pick-cancel').addEventListener('click', finishPicking);
}

function removePickerMenu() {
    const old = document.getElementById('memrise-picker-menu');
    if (old) old.remove();
}

function finishPicking() {
    isPickingMode = false;
    pickingStep = 0;
    tempElementSelector = null;
    document.body.style.cursor = "default";
    removePickerMenu();
}

function saveConfig(newConfig) {
    const contextKey = getCurrentContextKey();
    if (!savedConfigs[contextKey]) savedConfigs[contextKey] = [];
    
    const configList = savedConfigs[contextKey];
    const existingIndex = configList.findIndex(c => c.s1 === newConfig.s1);
    
    if (existingIndex !== -1) configList[existingIndex] = newConfig;
    else configList.push(newConfig);
    
    savedConfigs[contextKey] = configList;
    chrome.storage.local.set({ savedConfigs: savedConfigs }, () => {
        showNotification("✅ Đã lưu! Đang xử lý...");
        lastTranslatedKey = ""; 
        setTimeout(tryTranslate, 500);
    });
}

function highlightElement(el, color) {
    const originalOutline = el.style.outline;
    el.style.outline = `3px solid ${color}`;
    setTimeout(() => el.style.outline = originalOutline, 1000);
}

// --- 5. LOGIC DỊCH ---
const observer = new MutationObserver((mutations) => {
    if (!isExtensionActive || isPickingMode) return;
    const onlyOwnUi = mutations.every(m => {
        const t = m.target;
        return t && t.closest && (t.closest('#memrise-helper-overlay') || t.closest('#memrise-picker-menu'));
    });
    if (onlyOwnUi) return;
    if (window.location.pathname !== currentUrlPath) {
        currentUrlPath = window.location.pathname;
        lastTranslatedKey = "";
    }
    clearTimeout(window.translateTimer);
    window.translateTimer = setTimeout(tryTranslate, 400); 
});

observer.observe(document.body, { childList: true, subtree: true, characterData: true });

window.addEventListener('load', () => {
    lastTranslatedKey = "";
    setTimeout(tryTranslate, 1000); 
});

async function tryTranslate() {
    if (!workerUrl || !isValidHttpsUrl(workerUrl) || !isExtensionActive || isPickingMode) return;

    const contextKey = getCurrentContextKey();
    const configs = savedConfigs[contextKey];

    // Không có config cho trang này -> Ẩn overlay
    if (!configs || !Array.isArray(configs) || configs.length === 0) {
        toggleOverlayDisplay(false);
        return;
    }

    let bestMatch = null;
    let fallbackMatch = null; 

    for (const cfg of configs) {
        const el = await findBestElement(cfg.s1);
        if (el) {
            const text = getElementText(el);
            if (text) {
                bestMatch = { config: cfg, el1: el, text1: text };
                break; 
            } else {
                if (!fallbackMatch) fallbackMatch = { config: cfg, el1: el };
            }
        }
    }

    const selected = bestMatch || fallbackMatch;

    // Không tìm thấy phần tử nào khớp trên màn hình -> Ẩn overlay
    if (!selected) {
        toggleOverlayDisplay(false);
        return;
    }

    if (!bestMatch && fallbackMatch) {
        toggleOverlayDisplay(false);
        return;
    }

    // ĐÃ TÌM THẤY: Hiện overlay & Khôi phục kích thước
    toggleOverlayDisplay(true);

    let text1 = selected.text1;
    let text2 = "";
    let matchedConfig = selected.config;

    if (matchedConfig.type === 'pair') {
        const el2 = await findBestElement(matchedConfig.s2); 
        if (el2) text2 = getElementText(el2);
        if (!text1 && !text2) return; 
    }

    const currentKey = contextKey + "|" + matchedConfig.s1 + "|" + text1 + "|" + text2;
    if (lastTranslatedKey === currentKey) return;

    const reqSeq = ++translateRequestSeq;
    updateOverlayContent(`<span class="memrise-helper-loading">Đang dịch...</span>`);

    try {
        const res = await fetch(workerUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Client': 'laterano-addon'
            },
            body: JSON.stringify({ indoText: text1, engText: text2 }) 
        });
        
        if (!res.ok) throw new Error("Lỗi API");
        const data = await res.json();
        if (reqSeq !== translateRequestSeq) return;
        
        const safeFormatted = sanitizeOverlayHtml(data.result || "");
        let lines = safeFormatted.split(/\n|<br\s*\/?>/i).filter(line => line.trim() !== '');
        let mainMeaning = lines.length > 0 ? lines[0].replace(/^(-|•)?\s*(<b>.*?<\/b>:?)?\s*/i, '').trim() : "...";
        let details = lines.length > 1 ? lines.slice(1).join('<br>') : "";

        const finalHtml = `
            <div class="overlay-main-meaning">${mainMeaning || escapeHtmlSafe(text1)}</div>
            ${details ? `<div class="overlay-sub-detail">${details}</div>` : ''}
        `;

        updateOverlayContent(finalHtml);
        lastTranslatedKey = currentKey;
        
    } catch (e) {
        console.error(e);
        if (reqSeq === translateRequestSeq) {
            updateOverlayContent(`<span style="color:red; font-size:11px">Lỗi: ${escapeHtmlSafe(e.message)}</span>`);
        }
    }
}

// --- 6. UI ---
function createOverlay(posData) {
    const old = document.getElementById('memrise-helper-overlay');
    if (old) old.remove();

    const div = document.createElement('div');
    div.id = 'memrise-helper-overlay';
    // Áp dụng vị trí đã lưu
    if (posData) {
        div.style.left = posData.left; div.style.top = posData.top;
        div.style.width = posData.width; div.style.height = posData.height;
    }
    
    div.innerHTML = `
        <div class="overlay-header">Memrise Helper</div>
        <div class="overlay-content-wrapper">
            <div id="memrise-helper-content"><span style="font-size:13px">Sẵn sàng...</span></div>
        </div>
    `;
    document.body.appendChild(div);
    makeDraggable(div); makeResizable(div);
}

function makeDraggable(element) {
    const header = element.querySelector('.overlay-header');
    let isDragging = false, offsetX, offsetY;
    header.addEventListener('mousedown', (e) => {
        isDragging = true;
        offsetX = e.clientX - element.getBoundingClientRect().left;
        offsetY = e.clientY - element.getBoundingClientRect().top;
        element.style.cursor = 'grabbing';
    });
    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        e.preventDefault();
        const left = Math.max(8, Math.min(window.innerWidth - element.offsetWidth - 8, e.clientX - offsetX));
        const top = Math.max(8, Math.min(window.innerHeight - element.offsetHeight - 8, e.clientY - offsetY));
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
    });
    document.addEventListener('mouseup', () => {
        if (isDragging) { isDragging = false; element.style.cursor = 'default'; saveWindowPosition(); }
    });
}

function makeResizable(element) {
    new ResizeObserver(() => {
        // Chỉ lưu vị trí khi nó đang hiển thị (không bị ẩn bởi class hidden)
        if (!element.classList.contains('hidden')) {
            saveWindowPosition();
        }
    }).observe(element);
}

function saveWindowPosition() {
    const el = document.getElementById('memrise-helper-overlay');
    if (!el) return;
    
    // Cập nhật biến cache toàn cục
    cachedWinPos = { 
        left: el.style.left, 
        top: el.style.top, 
        width: el.style.width, 
        height: el.style.height 
    };
    
    chrome.storage.local.set({ winPos: cachedWinPos });
}

function updateOverlayContent(html) {
    const el = document.getElementById('memrise-helper-content');
    if (el) el.innerHTML = html;
}

function showNotification(msg) {
    const notif = document.createElement('div');
    notif.className = 'memrise-helper-notif';
    notif.innerText = msg;
    document.body.appendChild(notif);
    setTimeout(() => { notif.style.opacity = '0'; setTimeout(() => notif.remove(), 300); }, 3000);
}
