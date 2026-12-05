'use strict';

const PEER_PREFIX = 'quizarena-v1-';
const SHAPES = ['▲', '◆', '●', '■'];

const $ = sel => document.querySelector(sel);

function showToast(message, type = 'info') {
  if (typeof Toastify === 'function') {
    const colors = { success: '#26890c', error: '#e21b3c', info: '#333' };
    Toastify({
      text: String(message),
      duration: 2600,
      gravity: 'top',
      position: 'center',
      close: true,
      stopOnFocus: true,
      style: { background: colors[type] || colors.info, borderRadius: '8px', fontWeight: '700' },
    }).showToast();
    return;
  }
  let node = document.getElementById('qa-toast-fallback');
  if (!node) {
    node = document.createElement('div');
    node.id = 'qa-toast-fallback';
    node.setAttribute('role', 'status');
    node.style.cssText = 'position:fixed;z-index:9999;left:50%;top:16px;transform:translateX(-50%);background:#222;color:#fff;padding:12px 18px;border-radius:8px;font:700 14px system-ui;box-shadow:0 4px 16px #0005;max-width:90vw;text-align:center';
    document.body.appendChild(node);
  }
  node.textContent = String(message);
  node.hidden = false;
  clearTimeout(node._hideTimer);
  node._hideTimer = setTimeout(() => { node.hidden = true; }, 2600);
}

async function copyText(value) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(String(value));
      return true;
    }
  } catch (e) {}
  try {
    const field = document.createElement('textarea');
    field.value = String(value);
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;opacity:0;left:-9999px';
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand('copy');
    field.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === id));
  window.scrollTo(0, 0);
}

function showSub(root, id) {
  document.querySelectorAll(`#${root} > div`).forEach(v => v.classList.toggle('active', v.id === id));
  window.scrollTo(0, 0);
}

function ordinal(n) {
  return `ke-${n}`;
}

function joinUrl(pin) {
  return location.origin + location.pathname + '#join/' + pin;
}

'use strict';
const PROFILE_KEY = 'quizarena.player.v1';
const AVATAR_OPTIONS = ['😀','😎','🤓','🐱','🐼','🦊','🐸','🐵','🐯','🐰','🐻','🐲'];
function savedPlayer() { try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null'); } catch { return null; } }
function savePlayer(data) { localStorage.setItem(PROFILE_KEY, JSON.stringify(data)); }
function profileAvatar(key) { const n = Math.max(1, Math.min(12, Number(String(key || '').replace('avatar-', '')) || 1)); return AVATAR_OPTIONS[n - 1]; }
async function profileRequest(path, body) {
  const response = await fetch('/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || 'Permintaan gagal.'); return data;
}
function renderAccount() {
  const root = document.querySelector('#account-panel'); if (!root) return;
  const account = savedPlayer();
  if (account && account.accessToken && account.profile) {
    const p = account.profile;
    root.innerHTML = '<h2>Profil pemain</h2><div class="account-profile"><div class="account-avatar">' + profileAvatar(p.avatar) + '</div><div><b>' + esc(p.name) + '</b><small>ID: ' + esc(p.playerCode) + '</small><small>' + (p.wins || 0) + ' kemenangan · ' + (p.winRate || 0) + '% win rate</small></div></div><div class="account-actions"><button id="account-copy" class="btn">Salin ID</button><button id="account-logout" class="btn danger">Keluar akun</button></div><p id="account-note" class="muted"></p>';
    root.querySelector('#account-copy').onclick = async () => { await copyText(p.playerCode); showToast('ID pemain disalin.', 'success'); };
    root.querySelector('#account-logout').onclick = () => { if (confirm('Keluar dari akun di perangkat ini? Pastikan kode pemulihan sudah disimpan.')) { localStorage.removeItem(PROFILE_KEY); renderAccount(); } };
    return;
  }
  root.innerHTML = '<h2>Buat profil pemain</h2><p class="muted">Profil menyimpan nama dan identitasmu untuk permainan berikutnya.</p><input id="account-name" maxlength="20" placeholder="Nama panggilan (1–20 karakter)"><label class="muted">Pilih avatar</label><div id="avatar-picker" class="avatar-picker" role="group" aria-label="Pilih avatar">' + AVATAR_OPTIONS.map((a,i) => '<button type="button" class="avatar-choice' + (i === 0 ? ' selected' : '') + '" data-avatar="avatar-' + String(i+1).padStart(2,'0') + '" aria-pressed="' + (i === 0 ? 'true' : 'false') + '" aria-label="Avatar ' + (i+1) + '">' + a + '</button>').join('') + '</div><input id="account-avatar" type="hidden" value="avatar-01"><button id="account-register" class="btn primary">Buat akun</button><hr><h3>Pulihkan akun lama</h3><input id="account-code" maxlength="8" placeholder="ID pemain (8 karakter)"><input id="account-recovery-code" maxlength="32" placeholder="Kode pemulihan (32 karakter)"><button id="account-recover" class="btn secondary">Pulihkan akun</button><p id="account-note" class="muted"></p>';
  root.querySelectorAll('[data-avatar]').forEach(button => {
    button.addEventListener('click', () => {
      root.querySelectorAll('[data-avatar]').forEach(item => {
        const selected = item === button;
        item.classList.toggle('selected', selected);
        item.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      root.querySelector('#account-avatar').value = button.dataset.avatar;
    });
  });
  root.querySelector('#account-register').onclick = async () => {
    const note = root.querySelector('#account-note');
    try { note.textContent = 'Membuat akun…'; const data = await profileRequest('profile/register', { name: root.querySelector('#account-name').value.trim(), avatar: root.querySelector('#account-avatar').value }); savePlayer({ profile: data.profile, accessToken: data.accessToken }); renderAccount(); loadGroups(); alert('Akun berhasil dibuat. Simpan kode pemulihan ini di tempat aman:\n\n' + data.recoveryCode); }
    catch (e) { note.textContent = e.message; }
  };
  root.querySelector('#account-recover').onclick = async () => {
    const note = root.querySelector('#account-note');
    try { note.textContent = 'Memulihkan akun…'; const data = await profileRequest('profile/recover', { playerCode: root.querySelector('#account-code').value.trim(), recoveryCode: root.querySelector('#account-recovery-code').value.trim() }); savePlayer({ profile: data.profile, accessToken: data.accessToken }); renderAccount(); loadGroups(); showToast('Akun berhasil dipulihkan.', 'success'); }
    catch (e) { note.textContent = e.message; }
  };
}
function currentPlayerProfile() { return savedPlayer()?.profile || null; }
function initProfile() {
  document.querySelectorAll('[data-home-panel]').forEach(button => {
    button.addEventListener('click', () => {
      const key = button.dataset.homePanel;
      const panel = document.querySelector('#home-panel-' + key);
      const wasOpen = panel?.classList.contains('open');
      document.querySelectorAll('.home-panel').forEach(item => item.classList.remove('open'));
      document.querySelectorAll('[data-home-panel]').forEach(item => item.classList.remove('active'));
      if (panel && !wasOpen) {
        panel.classList.add('open');
        button.classList.add('active');
        panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  });
  renderAccount();
  loadGlobalLeaderboard();
  const searchButton = document.querySelector('#public-player-search');
  const codeInput = document.querySelector('#public-player-code');
  const refreshButton = document.querySelector('#leaderboard-refresh');
  const leaderboard = document.querySelector('#global-leaderboard');
  if (searchButton) searchButton.addEventListener('click', searchPublicPlayer);
  if (codeInput) codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') searchPublicPlayer(); });
  if (refreshButton) refreshButton.addEventListener('click', loadGlobalLeaderboard);
  if (leaderboard) leaderboard.addEventListener('click', e => {
    const button = e.target.closest('[data-player-code]');
    if (!button) return;
    codeInput.value = button.dataset.playerCode;
    searchPublicPlayer();
    document.querySelector('#public-player-result')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  loadGroups();
  document.querySelector('#group-create')?.addEventListener('click', createGroup);
  document.querySelector('#group-join')?.addEventListener('click', joinGroup);
  document.querySelector('#my-groups')?.addEventListener('click', e => {
    const button = e.target.closest('[data-group-id]');
    if (button) loadGroupLeaderboard(button.dataset.groupId);
  });
}

async function profileGet(path) {
  const response = await fetch('/api/' + path, { headers: { 'accept': 'application/json' }, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || 'Data tidak dapat dimuat.');
  return data;
}
function publicPlayerMarkup(p) {
  return '<div class="public-player"><div class="account-avatar">' + profileAvatar(p.avatar) + '</div><div><b>' + esc(p.name) + '</b><small>ID: ' + esc(p.playerCode) + '</small><small>' + (p.wins || 0) + ' kemenangan · ' + (p.gamesPlayed || 0) + ' pertandingan · ' + (p.winRate || 0) + '% win rate</small></div></div>';
}
async function loadGlobalLeaderboard() {
  const root = document.querySelector('#global-leaderboard');
  if (!root) return;
  root.innerHTML = '<p class="muted">Memuat peringkat…</p>';
  try {
    const data = await profileGet('leaderboard?limit=50');
    if (!data.players.length) { root.innerHTML = '<p class="muted">Belum ada pertandingan selesai. Jadilah pemain pertama!</p>'; return; }
    root.innerHTML = data.players.map((p,i) => '<div class="leaderboard-row"><b class="leaderboard-rank">' + (i+1) + '</b><span class="leaderboard-avatar">' + profileAvatar(p.avatar_key) + '</span><span class="leaderboard-name"><b>' + esc(p.display_name) + '</b><small>ID: ' + esc(p.player_code) + ' · ' + p.games_played + ' game</small></span><span class="leaderboard-stat"><b>' + p.wins + ' 🏆</b><small>' + p.win_rate + '%</small></span><button class="btn sm" data-player-code="' + esc(p.player_code) + '">Profil</button></div>').join('');
  } catch (e) { root.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
async function searchPublicPlayer() {
  const input = document.querySelector('#public-player-code');
  const root = document.querySelector('#public-player-result');
  const code = input.value.trim().toUpperCase();
  if (!/^[A-Z2-9]{8}$/.test(code)) { root.innerHTML = '<p class="err">Masukkan ID pemain 8 karakter.</p>'; return; }
  root.innerHTML = '<p class="muted">Mencari profil…</p>';
  try {
    const data = await profileGet('profile/public?code=' + encodeURIComponent(code));
    root.innerHTML = publicPlayerMarkup(data.profile);
  } catch (e) { root.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}

async function authenticatedRequest(path, method = 'GET', body = null) {
  const account = savedPlayer();
  if (!account?.accessToken) throw new Error('Buat atau pulihkan profil terlebih dahulu.');
  const options = { method, headers: { 'authorization': 'Bearer ' + account.accessToken, 'accept': 'application/json' }, cache: 'no-store' };
  if (body !== null) { options.headers['content-type'] = 'application/json'; options.body = JSON.stringify(body); }
  const response = await fetch('/api/' + path, options);
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || 'Permintaan gagal.');
  return data;
}
function renderGroupRows(groups) {
  const root = document.querySelector('#my-groups');
  if (!root) return;
  if (!groups.length) { root.innerHTML = '<p class="muted">Belum ada grup. Buat grup atau gabung dengan kode teman.</p>'; return; }
  root.innerHTML = groups.map(g => '<div class="group-row"><div><b>' + esc(g.name) + '</b><small>Kode: ' + esc(g.invite_code) + ' · ' + g.member_count + ' anggota</small></div><button class="btn sm" data-group-id="' + esc(g.id) + '">Peringkat</button></div>').join('');
}
async function loadGroups() {
  const root = document.querySelector('#my-groups');
  if (!root) return;
  if (!savedPlayer()?.accessToken) { root.innerHTML = '<p class="muted">Masuk ke profil pemain untuk memakai fitur grup.</p>'; return; }
  root.innerHTML = '<p class="muted">Memuat grup…</p>';
  try { const data = await authenticatedRequest('groups'); renderGroupRows(data.groups || []); }
  catch(e) { root.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
async function loadGroupLeaderboard(groupId) {
  const root = document.querySelector('#group-leaderboard');
  if (!root) return;
  root.innerHTML = '<p class="muted">Memuat peringkat grup…</p>';
  try {
    const data = await authenticatedRequest('groups/leaderboard?groupId=' + encodeURIComponent(groupId));
    root.innerHTML = '<h3>Peringkat grup</h3>' + (data.players.length ? data.players.map((p,i) => '<div class="leaderboard-row"><b class="leaderboard-rank">' + (i+1) + '</b><span class="leaderboard-avatar">' + profileAvatar(p.avatar_key) + '</span><span class="leaderboard-name"><b>' + esc(p.display_name) + '</b><small>ID: ' + esc(p.player_code) + ' · ' + p.games_played + ' game</small></span><span class="leaderboard-stat"><b>' + p.wins + ' 🏆</b><small>' + p.win_rate + '%</small></span></div>').join('') : '<p class="muted">Belum ada hasil pertandingan.</p>');
  } catch(e) { root.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
async function createGroup() {
  const input = document.querySelector('#group-name');
  try {
    const data = await authenticatedRequest('groups', 'POST', { name: input.value.trim() });
    input.value = '';
    await loadGroups();
    alert('Grup berhasil dibuat! Kode undangan: ' + data.group.inviteCode + '\nBagikan kode ini kepada teman.');
  } catch(e) { showToast(e.message, 'error'); }
}
async function joinGroup() {
  const input = document.querySelector('#group-invite-code');
  try {
    await authenticatedRequest('groups/join', 'POST', { inviteCode: input.value.trim().toUpperCase() });
    input.value = '';
    showToast('Berhasil bergabung ke grup.', 'success');
    loadGroups();
  } catch(e) { showToast(e.message, 'error'); }
}
