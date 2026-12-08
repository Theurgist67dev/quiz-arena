'use strict';

/* Player side: connects to the host peer over WebRTC and turns the phone
   into a Kahoot-style controller. */

const player = {
  peer: null, conn: null, name: '', qIndex: 0, ticker: null, gameOver: false, selectedAnswers: new Set(), savedGames: new Set(),
};

function playerShowJoinForm(pin) {
  playerTeardown();
  showSub('view-play', 'play-join');
  $('#p-pin').value = (pin || '').replace(/\D/g, '').slice(0, 6);
  const profile = currentPlayerProfile();
  $('#p-name').value = profile?.name || '';
  $('#p-name').readOnly = !!profile;
  $('#p-name').placeholder = profile ? 'Nama dari profil tersimpan' : 'Buat profil di beranda';
  $('#p-join-err').textContent = '';
  setCleanup(playerTeardown);
  ($('#p-pin').value ? $('#p-name') : $('#p-pin')).focus();
}

function playerTeardown() {
  clearInterval(player.ticker);
  if (player.peer) { player.peer.destroy(); player.peer = null; }
  player.conn = null;
  player.gameOver = false;
  $('#view-play').querySelectorAll('.psub').forEach(s => s.classList.remove('active'));
}

function playerJoin() {
  const pin = $('#p-pin').value.replace(/\D/g, '');
  const profile = currentPlayerProfile();
  const name = profile?.name || $('#p-name').value.trim();
  const errEl = $('#p-join-err');
  if (pin.length !== 6) { errEl.textContent = 'PIN permainan harus terdiri dari 6 angka.'; return; }
  if (!profile) { errEl.textContent = 'Buat atau pulihkan profil pemain terlebih dahulu di beranda.'; return; }
  if (!name) { errEl.textContent = 'Masukkan nama panggilan!'; return; }
  errEl.textContent = '';
  $('#p-join').disabled = true;

  const peer = new Peer({ debug: 1 });
  player.peer = peer;
  player.name = name;

  const fail = msg => {
    playerTeardown();
    showSub('view-play', 'play-join');
    $('#p-join').disabled = false;
    errEl.textContent = msg;
  };

  peer.on('open', () => {
    const conn = peer.connect(PEER_PREFIX + pin, { reliable: true });
    player.conn = conn;
    conn.on('open', () => conn.send({ t: 'join', name, playerCode: profile.playerCode }));
    conn.on('data', d => playerOnMessage(d));
    conn.on('close', () => {
      if (!player.gameOver && player.peer) {
        showSub('view-play', 'play-dropped');
      }
    });
  });
  peer.on('error', err => {
    if (err.type === 'peer-unavailable') fail('Permainan tidak ditemukan — periksa PIN.');
    else fail('Koneksi gagal (' + err.type + '). Periksa internetmu.');
  });
}

function playerOnMessage(d) {
  if (!d || typeof d !== 'object') return;
  switch (d.t) {
    case 'welcome':
      $('#p-join').disabled = false;
      $('#pw-name').textContent = d.name;
      showSub('view-play', 'play-wait');
      if (d.inGame) $('#play-wait .muted').textContent = 'Permainan sedang berjalan — kamu akan bergabung pada pertanyaan berikutnya!';
      break;

    case 'q': {
      player.qIndex = d.i;
      player.selectedAnswers = new Set();
      $('#pq-progress').textContent = `Pertanyaan ${d.i + 1}/${d.n} · Pilih semua jawaban benar, lalu kirim`;
      $('#pq-text').textContent = d.text;
      $('#pq-grid').innerHTML = d.answers.map((a, k) => `
        <button type="button" class="answer-tile c${k}" data-c="${k}" aria-pressed="false">
          <span class="shape">${SHAPES[k]}</span><span class="atext">${esc(a)}</span>
        </button>`).join('') + '<button type="button" id="pq-submit" class="btn primary big full" disabled>Kirim jawaban</button>';
      const endAt = Date.now() + d.secs * 1000;
      clearInterval(player.ticker);
      const tick = () => {
        const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
        $('#pq-timer').textContent = left;
        if (left <= 0) clearInterval(player.ticker);
      };
      tick();
      player.ticker = setInterval(tick, 250);
      showSub('view-play', 'play-question');
      break;
    }

    case 'reveal': {
      clearInterval(player.ticker);
      const box = $('#play-result');
      box.classList.remove('good', 'bad');
      box.classList.add(d.gotIt ? 'good' : 'bad');
      $('#pr-verdict').textContent = d.gotIt ? 'Benar! ✔' : (d.answered ? 'Salah ✘' : 'Terlambat ⌛');
      $('#pr-points').textContent = '+' + d.points;
      $('#pr-streak').textContent = d.streak >= 2 ? `🔥 Jawaban benar beruntun: ${d.streak}` : '';
      $('#pr-rank').textContent = `Peringkatmu ${ordinal(d.rank)} dari ${d.total} pemain`;
      $('#pr-correction').textContent = d.correctAnswer ? (d.gotIt ? `Jawaban benar: ${d.correctAnswer}` : `Jawaban yang benar: ${d.correctAnswer}`) : '';
      $('#pr-explanation').textContent = d.explanation || 'Belum ada penjelasan untuk pertanyaan ini.';
      $('#pr-next').disabled = false;
      $('#pr-status').textContent = 'Tekan Lanjut jika sudah siap. Permainan menunggu pemain lain.';
      $('#pr-next').onclick = () => {
        if (!player.conn || !player.conn.open) return;
        $('#pr-next').disabled = true;
        $('#pr-status').textContent = 'Kamu sudah siap. Menunggu pemain lain…';
        player.conn.send({ t: 'ready', i: player.qIndex });
      };
      showSub('view-play', 'play-result');
      break;
    }

    case 'board': {
      const rows = (d.players || []).map((entry, i) => `
        <div class="board-row ${i === 0 ? 'gold' : ''}">
          <span class="rank">${i + 1}</span><span class="name">${esc(entry.name)}</span>
          <span class="pts">${entry.score}</span>
        </div>`).join('');
      $('#pb-rows').innerHTML = rows || '<p class="on-dark">Belum ada skor.</p>';
      $('#pb-next').textContent = d.last ? 'Lihat podium 🏆' : 'Lanjut';
      $('#pb-next').disabled = false;
      $('#pb-next').onclick = () => {
        if (!player.conn || !player.conn.open) return;
        $('#pb-next').disabled = true;
        $('#pb-status').textContent = 'Menunggu pemain lain…';
        player.conn.send({ t: 'ready', i: d.i });
      };
      $('#pb-status').textContent = 'Tekan Lanjut jika sudah siap ke ronde berikutnya.';
      showSub('view-play', 'play-board');
      break;
    }

    case 'end': {
      player.gameOver = true;
      if (d.gameId && d.startedAt && !player.savedGames.has(d.gameId)) {
        player.savedGames.add(d.gameId);
        authenticatedRequest('games/complete', 'POST', {
          gameId: d.gameId, startedAt: d.startedAt, total: d.total,
          placement: d.rank, score: d.score,
        }).then(() => showToast('Hasil pertandinganmu tersimpan.', 'success'))
          .catch(error => {
            player.savedGames.delete(d.gameId);
            showToast('Hasil belum tersimpan: ' + error.message, 'error');
          });
      }
      $('#pe-rank').textContent = `Peringkat ${ordinal(d.rank)}, ${player.name}!`;
      $('#pe-score').textContent = `Skor akhir: ${d.score} poin`;
      const ranked = d.players || [];
      const step = (entry, cls, place) => entry ? `
        <div class="step ${cls}">
          <span class="p-name">${esc(entry.name)}</span>
          <span class="p-pts">${entry.score} poin</span>
          <div class="block">${place}</div>
        </div>` : '';
      $('#pe-podium').innerHTML =
        step(ranked[1], 's2', '2') + step(ranked[0], 's1', '1') + step(ranked[2], 's3', '3');
      $('#pe-rest').innerHTML = ranked.slice(3).map((entry, i) => `
        <div class="board-row">
          <span class="rank">${i + 4}</span><span class="name">${esc(entry.name)}</span>
          <span class="pts">${entry.score}</span>
        </div>`).join('');
      showSub('view-play', 'play-end');
      break;
    }

    case 'kick':
      player.gameOver = true;
      $('#pd-msg').textContent = d.reason || 'Kamu dikeluarkan dari permainan.';
      showSub('view-play', 'play-dropped');
      break;
  }
}

function initPlayerEvents() {
  $('#p-join').addEventListener('click', playerJoin);
  $('#p-name').addEventListener('keydown', e => { if (e.key === 'Enter') playerJoin(); });

  $('#pb-next').addEventListener('click', () => {});

  $('#pq-grid').addEventListener('click', e => {
    const submit = e.target.closest('#pq-submit');
    if (submit) {
      if (!player.conn || !player.conn.open || player.selectedAnswers.size === 0) return;
      player.conn.send({ t: 'a', i: player.qIndex, c: [...player.selectedAnswers] });
      submit.disabled = true;
      showSub('view-play', 'play-answered');
      return;
    }
    const btn = e.target.closest('button[data-c]');
    if (!btn || !player.conn || !player.conn.open) return;
    const choice = Number(btn.dataset.c);
    if (player.selectedAnswers.has(choice)) {
      player.selectedAnswers.delete(choice);
      btn.classList.remove('selected');
      btn.setAttribute('aria-pressed', 'false');
    } else {
      player.selectedAnswers.add(choice);
      btn.classList.add('selected');
      btn.setAttribute('aria-pressed', 'true');
    }
    const submitButton = $('#pq-submit');
    if (submitButton) submitButton.disabled = player.selectedAnswers.size === 0;
  });
}
