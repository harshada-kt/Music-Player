// ---------- State ----------
let ytPlayer = null;
let playerReady = false;
let queue = [];          // { id, title, channel, thumb }
let currentIndex = -1;
let isSeeking = false;
let progressTimer = null;

const KEY_STORAGE_NAME = 'sideline_yt_api_key';

// ---------- DOM refs ----------
const els = {
  searchForm: document.getElementById('searchForm'),
  searchInput: document.getElementById('searchInput'),
  settingsBtn: document.getElementById('settingsBtn'),
  modal: document.getElementById('settingsModal'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  rememberKey: document.getElementById('rememberKey'),
  saveKeyBtn: document.getElementById('saveKeyBtn'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  cassette: document.getElementById('cassette'),
  trackEyebrow: document.getElementById('trackEyebrow'),
  trackTitle: document.getElementById('trackTitle'),
  trackArtist: document.getElementById('trackArtist'),
  seek: document.getElementById('seek'),
  timeCurrent: document.getElementById('timeCurrent'),
  timeTotal: document.getElementById('timeTotal'),
  playBtn: document.getElementById('playBtn'),
  prevBtn: document.getElementById('prevBtn'),
  nextBtn: document.getElementById('nextBtn'),
  volume: document.getElementById('volume'),
  queueList: document.getElementById('queueList'),
  queueCount: document.getElementById('queueCount'),
};

// ---------- API key handling ----------
function getApiKey() {
  return sessionStorage.getItem(KEY_STORAGE_NAME) || localStorage.getItem(KEY_STORAGE_NAME) || '';
}
function setApiKey(key, remember) {
  sessionStorage.setItem(KEY_STORAGE_NAME, key);
  if (remember) localStorage.setItem(KEY_STORAGE_NAME, key);
  else localStorage.removeItem(KEY_STORAGE_NAME);
}

els.settingsBtn.addEventListener('click', () => {
  els.apiKeyInput.value = getApiKey();
  els.modal.classList.remove('hidden');
});
els.closeModalBtn.addEventListener('click', () => els.modal.classList.add('hidden'));
els.saveKeyBtn.addEventListener('click', () => {
  const key = els.apiKeyInput.value.trim();
  setApiKey(key, els.rememberKey.checked);
  els.modal.classList.add('hidden');
});

// ---------- YouTube IFrame API ----------
window.onYouTubeIframeAPIReady = function () {
  ytPlayer = new YT.Player('player', {
    height: '1',
    width: '1',
    playerVars: { playsinline: 1 },
    events: {
      onReady: () => { playerReady = true; ytPlayer.setVolume(Number(els.volume.value)); },
      onStateChange: onPlayerStateChange,
    },
  });
};

function onPlayerStateChange(event) {
  const state = event.data;
  if (state === YT.PlayerState.PLAYING) {
    setPlayingUI(true);
    startProgressLoop();
  } else if (state === YT.PlayerState.PAUSED) {
    setPlayingUI(false);
    stopProgressLoop();
  } else if (state === YT.PlayerState.ENDED) {
    setPlayingUI(false);
    stopProgressLoop();
    playNext();
  }
}

function setPlayingUI(playing) {
  els.playBtn.textContent = playing ? '⏸' : '▶';
  els.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  els.cassette.classList.toggle('is-playing', playing);
}

// ---------- Search ----------
els.searchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = els.searchInput.value.trim();
  if (!query) return;

  const videoId = extractVideoId(query);
  if (videoId) {
    addByVideoId(videoId);
    els.searchInput.value = '';
    return;
  }

  const key = getApiKey();
  if (!key) {
    els.modal.classList.remove('hidden');
    els.apiKeyInput.focus();
    return;
  }

  els.searchInput.disabled = true;
  try {
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=8&q=${encodeURIComponent(query)}&key=${key}`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) {
      alert('YouTube API error: ' + data.error.message);
      return;
    }
    (data.items || []).forEach(item => {
      queue.push({
        id: item.id.videoId,
        title: decodeHtml(item.snippet.title),
        channel: decodeHtml(item.snippet.channelTitle),
        thumb: item.snippet.thumbnails?.default?.url || '',
      });
    });
    renderQueue();
    if (currentIndex === -1 && queue.length > 0) {
      playAtIndex(0);
    }
  } catch (err) {
    alert('Could not reach YouTube. Check your connection or API key.');
  } finally {
    els.searchInput.disabled = false;
    els.searchInput.value = '';
  }
});

function extractVideoId(text) {
  const m = text.match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/);
  return m ? m[1] : null;
}

async function addByVideoId(id) {
  queue.push({ id, title: 'YouTube track', channel: 'Loading details…', thumb: '' });
  renderQueue();
  const key = getApiKey();
  const newIndex = queue.length - 1;
  if (currentIndex === -1) playAtIndex(newIndex);
  if (!key) return;
  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${id}&key=${key}`;
    const res = await fetch(url);
    const data = await res.json();
    const item = data.items && data.items[0];
    if (item) {
      queue[newIndex].title = decodeHtml(item.snippet.title);
      queue[newIndex].channel = decodeHtml(item.snippet.channelTitle);
      queue[newIndex].thumb = item.snippet.thumbnails?.default?.url || '';
      renderQueue();
      if (currentIndex === newIndex) updateNowPlayingLabel();
    }
  } catch (err) { /* silent — playback still works without metadata */ }
}

function decodeHtml(str) {
  const el = document.createElement('textarea');
  el.innerHTML = str;
  return el.value;
}

// ---------- Queue rendering ----------
function renderQueue() {
  els.queueCount.textContent = String(queue.length).padStart(2, '0');
  if (queue.length === 0) {
    els.queueList.innerHTML = '<li class="queue-empty">Your queue is empty. Search above to add tracks.</li>';
    return;
  }
  els.queueList.innerHTML = '';
  queue.forEach((track, i) => {
    const li = document.createElement('li');
    li.className = 'queue-item' + (i === currentIndex ? ' active' : '');
    li.innerHTML = `
      <span class="queue-index mono">${String(i + 1).padStart(2, '0')}</span>
      <img class="queue-thumb" src="${track.thumb}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"/>
      <span class="queue-meta">
        <span class="queue-title">${escapeHtml(track.title)}</span>
        <span class="queue-channel">${escapeHtml(track.channel)}</span>
      </span>
      <button class="queue-remove" aria-label="Remove from queue" data-index="${i}">✕</button>
    `;
    li.addEventListener('click', (e) => {
      if (e.target.closest('.queue-remove')) return;
      playAtIndex(i);
    });
    li.querySelector('.queue-remove').addEventListener('click', () => removeFromQueue(i));
    els.queueList.appendChild(li);
  });
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

function removeFromQueue(index) {
  queue.splice(index, 1);
  if (index === currentIndex) {
    stopProgressLoop();
    currentIndex = -1;
    if (ytPlayer) ytPlayer.stopVideo();
    resetNowPlaying();
  } else if (index < currentIndex) {
    currentIndex -= 1;
  }
  renderQueue();
}

// ---------- Playback control ----------
function playAtIndex(index) {
  if (index < 0 || index >= queue.length || !playerReady) return;
  currentIndex = index;
  ytPlayer.loadVideoById(queue[index].id);
  updateNowPlayingLabel();
  renderQueue();
}

function updateNowPlayingLabel() {
  const track = queue[currentIndex];
  if (!track) return;
  els.trackEyebrow.textContent = 'NOW PLAYING';
  els.trackTitle.textContent = track.title;
  els.trackArtist.textContent = track.channel;
}

function resetNowPlaying() {
  els.trackEyebrow.textContent = 'NOTHING LOADED';
  els.trackTitle.textContent = 'Search to cue up a track';
  els.trackArtist.textContent = '—';
  els.timeCurrent.textContent = '0:00';
  els.timeTotal.textContent = '0:00';
  els.seek.value = 0;
  updateSeekFill(0);
}

els.playBtn.addEventListener('click', () => {
  if (!playerReady) return;
  if (currentIndex === -1) {
    if (queue.length > 0) playAtIndex(0);
    return;
  }
  const state = ytPlayer.getPlayerState();
  if (state === YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
  else ytPlayer.playVideo();
});

els.prevBtn.addEventListener('click', () => {
  if (currentIndex > 0) playAtIndex(currentIndex - 1);
});

els.nextBtn.addEventListener('click', playNext);

function playNext() {
  if (currentIndex + 1 < queue.length) playAtIndex(currentIndex + 1);
}

els.volume.addEventListener('input', () => {
  if (playerReady) ytPlayer.setVolume(Number(els.volume.value));
});

// ---------- Progress / seek ----------
function startProgressLoop() {
  stopProgressLoop();
  progressTimer = setInterval(() => {
    if (!playerReady || isSeeking) return;
    const duration = ytPlayer.getDuration() || 0;
    const current = ytPlayer.getCurrentTime() || 0;
    const pct = duration ? (current / duration) * 1000 : 0;
    els.seek.value = pct;
    updateSeekFill(pct / 10);
    els.timeCurrent.textContent = formatTime(current);
    els.timeTotal.textContent = formatTime(duration);
  }, 500);
}

function stopProgressLoop() {
  if (progressTimer) clearInterval(progressTimer);
  progressTimer = null;
}

function formatTime(sec) {
  sec = Math.floor(sec || 0);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function updateSeekFill(pct) {
  els.seek.style.setProperty('--fill', pct + '%');
}

els.seek.addEventListener('mousedown', () => { isSeeking = true; });
els.seek.addEventListener('touchstart', () => { isSeeking = true; });
els.seek.addEventListener('input', () => {
  updateSeekFill(Number(els.seek.value) / 10);
});
els.seek.addEventListener('change', () => {
  if (!playerReady || currentIndex === -1) { isSeeking = false; return; }
  const duration = ytPlayer.getDuration() || 0;
  const seekTo = (Number(els.seek.value) / 1000) * duration;
  ytPlayer.seekTo(seekTo, true);
  isSeeking = false;
});

// ---------- Init ----------
renderQueue();
resetNowPlaying();
updateSeekFill(0);
