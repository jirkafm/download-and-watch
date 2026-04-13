const {
  THEME_STORAGE_KEY,
  readStoredThemePreference,
  resolveActiveTheme,
  nextThemePreference,
} = window.DownloadAndWatchTheme;

const videoListEl = document.getElementById('videoList');
const videoCountEl = document.getElementById('videoCount');
const currentVideoTitleEl = document.getElementById('currentVideoTitle');
const historyListEl = document.getElementById('historyList');
const emptyStateEl = document.getElementById('emptyState');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');
const themeToggleBtn = document.getElementById('themeToggle');

const openDownloadDialogBtn = document.getElementById('openDownloadDialog');
const downloadDialog = document.getElementById('downloadDialog');
const cancelDialogBtn = document.getElementById('cancelDialog');
const downloadForm = document.getElementById('downloadForm');
const downloadUrlsEl = document.getElementById('downloadUrls');
const downloadStatusEl = document.getElementById('downloadStatus');
const confirmDownloadBtn = document.getElementById('confirmDownload');
const backgroundDownloadBtn = document.getElementById('backgroundDownload');

const removeDialog = document.getElementById('removeDialog');
const removeForm = document.getElementById('removeForm');
const removeVideoNameEl = document.getElementById('removeVideoName');
const removeStatusEl = document.getElementById('removeStatus');
const cancelRemoveBtn = document.getElementById('cancelRemove');
const toastContainer = document.getElementById('toastContainer');

const playerElement = document.getElementById('player');
const player = new Plyr(playerElement, {
  controls: [
    'play-large', 'play', 'progress', 'current-time', 'mute',
    'volume', 'settings', 'pip', 'airplay', 'fullscreen'
  ],
  fullscreen: { enabled: true, fallback: true, iosNative: true }
});

let videosState = [];
let selectedVideoName = null;
let videoToRemove = null;
const seenHistoryIds = new Set();
let historyInitialized = false;
const themeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
let themePreference = readStoredThemePreference(localStorage);

function formatThemeLabel(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function applyThemePreference() {
  const activeTheme = resolveActiveTheme(themePreference, themeMediaQuery.matches);
  document.documentElement.dataset.theme = activeTheme;
  themeToggleBtn.textContent = formatThemeLabel(themePreference);
  themeToggleBtn.setAttribute('aria-label', `Theme: ${themePreference}`);
  themeToggleBtn.setAttribute('title', `Theme: ${themePreference}`);
}

function persistThemePreference() {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, themePreference);
  } catch {
    // Continue with in-memory preference when storage is unavailable.
  }
  applyThemePreference();
}

themeToggleBtn.addEventListener('click', () => {
  themePreference = nextThemePreference(themePreference);
  persistThemePreference();
});

themeMediaQuery.addEventListener('change', () => {
  if (themePreference === 'system') {
    applyThemePreference();
  }
});

applyThemePreference();

function getVideoMimeType(fileName) {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const types = {
    mp4: 'video/mp4',
    mkv: 'video/x-matroska',
    webm: 'video/webm',
    mov: 'video/quicktime',
    avi: 'video/x-msvideo',
    m4v: 'video/x-m4v',
    flv: 'video/x-flv',
    wmv: 'video/x-ms-wmv',
    mpg: 'video/mpeg',
    mpeg: 'video/mpeg',
    ts: 'video/mp2t'
  };
  return types[ext] || 'video/mp4';
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function renderVideos(videos) {
  videosState = videos;
  videoCountEl.textContent = String(videos.length);
  emptyStateEl.classList.toggle('hidden', videos.length > 0);

  videoListEl.innerHTML = videos.map((video, idx) => {
    const active = selectedVideoName === video.name ? 'active' : '';
    return `<li class="video-row">
      <button class="video-item-btn ${active}" data-index="${idx}">${escapeHtml(video.name)}</button>
      <button class="video-delete-btn" data-delete-name="${escapeHtml(video.name)}" title="Delete video" aria-label="Delete ${escapeHtml(video.name)}">x</button>
    </li>`;
  }).join('');

  const buttons = videoListEl.querySelectorAll('.video-item-btn');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-index'));
      if (!Number.isNaN(idx) && videosState[idx]) {
        selectVideo(videosState[idx]);
      }
    });
  });

  const deleteButtons = videoListEl.querySelectorAll('.video-delete-btn');
  deleteButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.getAttribute('data-delete-name') || '';
      openRemoveDialog(name);
    });
  });

  if (!selectedVideoName && videos.length > 0) {
    selectVideo(videos[0]);
  }

  if (selectedVideoName && !videos.some((v) => v.name === selectedVideoName)) {
    selectedVideoName = null;
    currentVideoTitleEl.textContent = 'No video selected';
    player.source = {
      type: 'video',
      title: '',
      sources: []
    };
  }
}

function selectVideo(video) {
  if (!video) {
    return;
  }
  selectedVideoName = video.name;
  currentVideoTitleEl.textContent = video.name;

  player.source = {
    type: 'video',
    title: video.name,
    sources: [{
      src: video.url,
      type: getVideoMimeType(video.name)
    }],
    tracks: Array.isArray(video.tracks) ? video.tracks : []
  };

  renderVideos(videosState);
}

function renderHistory(history) {
  const freshEntries = [];
  for (const item of history) {
    if (item && item.id && !seenHistoryIds.has(item.id)) {
      freshEntries.push(item);
      seenHistoryIds.add(item.id);
    }
  }

  historyListEl.innerHTML = history.slice(0, 100).map((item) => {
    const statusClass = item.status === 'success' ? 'success' : 'failed';
    const files = Array.isArray(item.files) && item.files.length > 0
      ? item.files.join(', ')
      : 'No detected files';
    const date = new Date(item.finishedAt || item.startedAt || Date.now()).toLocaleString();

    return `<li class="history-item">
      <div class="history-item-head">
        <span><span class="status-chip ${statusClass}">${escapeHtml(item.status.toUpperCase())}</span> ${escapeHtml(date)}</span>
        <button class="history-delete-btn" data-history-id="${escapeHtml(item.id || '')}" title="Remove history entry" aria-label="Remove history entry from ${escapeHtml(date)}">x</button>
      </div>
      <div><strong>URL:</strong> ${escapeHtml(item.url)}</div>
      <div><strong>Files:</strong> ${escapeHtml(files)}</div>
      ${item.failureReason ? `<div><strong>Reason:</strong> ${escapeHtml(item.failureReason)}</div>` : ''}
      ${item.exitCode !== null && item.exitCode !== undefined ? `<div><strong>Exit code:</strong> ${escapeHtml(String(item.exitCode))}</div>` : ''}
      ${item.signal ? `<div><strong>Signal:</strong> ${escapeHtml(item.signal)}</div>` : ''}
      ${item.error ? `<div><strong>Error:</strong> ${escapeHtml(item.error)}</div>` : ''}
      ${item.stderrTail ? `<details><summary>stderr tail</summary><pre>${escapeHtml(item.stderrTail)}</pre></details>` : ''}
      ${item.stdoutTail ? `<details><summary>stdout tail</summary><pre>${escapeHtml(item.stdoutTail)}</pre></details>` : ''}
    </li>`;
  }).join('');

  const deleteButtons = historyListEl.querySelectorAll('.history-delete-btn');
  deleteButtons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-history-id') || '';
      if (!id) {
        return;
      }
      btn.disabled = true;
      try {
        await fetchJson(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
        seenHistoryIds.delete(id);
        await loadHistory();
      } catch {
        btn.disabled = false;
      }
    });
  });

  if (historyInitialized) {
    for (const entry of freshEntries) {
      showToast(entry);
    }
  } else {
    historyInitialized = true;
  }
}

async function loadVideos() {
  const data = await fetchJson('/api/videos');
  renderVideos(data.videos || []);
}

async function loadHistory() {
  const data = await fetchJson('/api/history');
  renderHistory(data.history || []);
}

function openDialog() {
  downloadStatusEl.textContent = '';
  downloadDialog.showModal();
  downloadUrlsEl.focus();
}

function closeDialog() {
  downloadDialog.close();
}

function openRemoveDialog(videoName) {
  videoToRemove = videoName;
  removeStatusEl.textContent = '';
  removeVideoNameEl.textContent = videoName;
  removeDialog.showModal();
}

function closeRemoveDialog() {
  removeDialog.close();
  videoToRemove = null;
}

function showToast(entry) {
  if (!entry || entry.status !== 'success' && entry.status !== 'failed') {
    return;
  }
  const toast = document.createElement('div');
  toast.className = `toast ${entry.status === 'success' ? 'success' : 'failed'}`;
  const files = Array.isArray(entry.files) && entry.files.length > 0 ? entry.files.join(', ') : entry.url;
  toast.innerHTML = `<strong>${entry.status === 'success' ? 'Downloaded' : 'Download failed'}</strong><span>${escapeHtml(files)}</span>`;
  toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade');
    setTimeout(() => toast.remove(), 350);
  }, 3800);
}

openDownloadDialogBtn.addEventListener('click', openDialog);
cancelDialogBtn.addEventListener('click', closeDialog);
cancelRemoveBtn.addEventListener('click', closeRemoveDialog);

downloadForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const urlsText = downloadUrlsEl.value.trim();
  if (!urlsText) {
    downloadStatusEl.textContent = 'Please provide at least one URL.';
    return;
  }

  confirmDownloadBtn.disabled = true;
  downloadStatusEl.textContent = 'Downloading... this can take some time.';

  try {
    const result = await fetchJson('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urlsText })
    });

    const failedCount = (result.results || []).filter((r) => r.status !== 'success').length;
    downloadStatusEl.textContent = failedCount > 0
      ? `Finished with ${failedCount} failed item(s).`
      : 'Download finished successfully.';

    await Promise.all([loadVideos(), loadHistory()]);
  } catch (error) {
    downloadStatusEl.textContent = `Download failed: ${error.message}`;
  } finally {
    confirmDownloadBtn.disabled = false;
  }
});

backgroundDownloadBtn.addEventListener('click', async () => {
  const urlsText = downloadUrlsEl.value.trim();
  if (!urlsText) {
    downloadStatusEl.textContent = 'Please provide at least one URL.';
    return;
  }
  backgroundDownloadBtn.disabled = true;
  confirmDownloadBtn.disabled = true;
  downloadStatusEl.textContent = 'Queueing background downloads...';
  try {
    const result = await fetchJson('/api/download/background', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urlsText })
    });
    downloadStatusEl.textContent = `${result.message}. Queue size: ${result.queueSize}.`;
    await Promise.all([loadVideos(), loadHistory()]);
    setTimeout(() => closeDialog(), 400);
  } catch (error) {
    downloadStatusEl.textContent = `Queue failed: ${error.message}`;
  } finally {
    backgroundDownloadBtn.disabled = false;
    confirmDownloadBtn.disabled = false;
  }
});

removeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!videoToRemove) {
    return;
  }
  removeStatusEl.textContent = 'Removing video...';
  try {
    await fetchJson(`/api/videos/${encodeURIComponent(videoToRemove)}`, { method: 'DELETE' });
    removeStatusEl.textContent = 'Video removed.';
    await loadVideos();
    setTimeout(() => closeRemoveDialog(), 300);
  } catch (error) {
    removeStatusEl.textContent = `Delete failed: ${error.message}`;
  }
});

clearHistoryBtn.addEventListener('click', async () => {
  clearHistoryBtn.disabled = true;
  try {
    await fetchJson('/api/history', { method: 'DELETE' });
    seenHistoryIds.clear();
    historyInitialized = true;
    await loadHistory();
  } catch {
    // Keep current state on failure.
  } finally {
    clearHistoryBtn.disabled = false;
  }
});

window.addEventListener('DOMContentLoaded', async () => {
  try {
    await Promise.all([loadVideos(), loadHistory()]);
    setInterval(async () => {
      try {
        await Promise.all([loadVideos(), loadHistory()]);
      } catch {
        // Keep polling despite transient failures.
      }
    }, 5000);
  } catch (error) {
    downloadStatusEl.textContent = `Failed to load data: ${error.message}`;
  }
});
