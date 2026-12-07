// popup.js (Manifest V3 - async/await & scoped host permissions)
function isValidHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

(async function initPopup() {
  try {
    const syncData = await chrome.storage.sync.get(['workerUrl']);
    if (syncData.workerUrl) {
      document.getElementById('url').value = syncData.workerUrl;
    }
    const localData = await chrome.storage.local.get(['isActive']);
    document.getElementById('activeToggle').checked = localData.isActive !== false;
  } catch (err) {
    console.warn('Popup storage init warning:', err);
  }
})();

document.getElementById('activeToggle').addEventListener('change', async (e) => {
  const isActive = e.target.checked;
  try {
    await chrome.storage.local.set({ isActive });
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, { action: 'toggleActive', state: isActive }).catch(() => {});
    }
  } catch (err) {
    console.warn('Toggle error:', err);
  }
});

document.getElementById('saveBtn').addEventListener('click', async () => {
  const url = document.getElementById('url').value.trim();
  if (!url || !isValidHttpsUrl(url)) {
    alert('Vui lòng nhập URL HTTPS hợp lệ (ví dụ: https://ai-free.ngxuanhai123.workers.dev/add-tuvung)!');
    return;
  }

  // Nếu người dùng nhập domain tùy chỉnh ngoài *.ngxuanhai123.workers.dev, xin cấp quyền ngay trong user gesture (không await trước đó)
  const parsed = new URL(url);
  let permPromise = Promise.resolve(true);
  if (!parsed.hostname.endsWith('.ngxuanhai123.workers.dev') && chrome.permissions?.request) {
    permPromise = chrome.permissions.request({ origins: [`${parsed.origin}/*`] }).catch(() => false);
  }

  try {
    await permPromise;
    await chrome.storage.sync.set({ workerUrl: url });
    const btn = document.getElementById('saveBtn');
    btn.innerText = 'Đã lưu! ✅';
    setTimeout(() => { btn.innerText = '💾 Lưu Cấu Hình'; }, 1500);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, { action: 'updateUrl', url }).catch(() => {});
    }
  } catch (err) {
    console.warn('Save URL error:', err);
  }
});

document.getElementById('pickBtn').addEventListener('click', async () => {
  const isActive = document.getElementById('activeToggle').checked;
  if (!isActive) {
    alert('Vui lòng BẬT extension trước khi chỉ điểm.');
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, { action: 'togglePick', state: true }).catch(() => {});
      window.close();
    }
  } catch (err) {
    console.warn('Pick mode error:', err);
  }
});
