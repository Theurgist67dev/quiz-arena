'use strict';

/* The host's browser IS the game server. It opens a PeerJS peer whose id encodes
   the 6-digit game PIN; players connect directly over WebRTC data channels. */

let hostGame = null;

function startHost(quizId) {
  const stored = getQuiz(quizId);
  if (!stored) { location.hash = 'library'; return; }
  const problems = validateQuiz(stored);
  if (problems.length) {
    alert('Perbaiki hal berikut sebelum memulai:\n\n' + problems.join('\n'));
    location.hash = 'editor/' + stored.id;
    return;
  }
  showView('view-host');
  hostGame = new HostGame(normalizeQuiz(stored));
  hostGame.openRoom();
  setCleanup(() => { if (hostGame) { hostGame.destroy(); hostGame = null; } });
}

class HostGame {
  constructor(quiz) {
    this.quiz = quiz;
    this.players = new Map();   // conn.connectionId -> {conn, name, score, streak, choice, answerMs}
    this.qIndex = -1;
    this.phase = 'lobby';
    this.peer = null;
    this.ticker = null;
    this.revealTimer = null;
    this.idTries = 0;
    this.destroyed = false;
    this.gameId = crypto.randomUUID();
    this.startedAt = null;
    this.resultsSaved = false;
  }

  /* ---------- room / connections ---------- */

  openRoom() {
    this.pin = String(Math.floor(100000 + Math.random() * 900000));
    showSub('view-host', 'host-connecting');
    const peer = new Peer(PEER_PREFIX + this.pin, { debug: 1 });
    this.peer = peer;
    peer.on('open', () => this.renderLobby());
    peer.on('connection', conn => this.onConnection(conn));
    peer.on('error', err => {
      if (this.destroyed) return;
      if (err.type === 'unavailable-id' && this.idTries++ < 4) {
        peer.destroy();
        this.openRoom();               // PIN collision — roll a new one
      } else if (err.type === 'peer-unavailable') {
        /* a player vanished mid-handshake; harmless */
      } else {
        this.fatal(`Tidak dapat terhubung ke layanan koneksi (${err.type}). Periksa internet lalu coba lagi.`);
      }
    });
    peer.on('disconnected', () => {
      if (!this.destroyed) peer.reconnect();  // keep the room joinable
    });
  }

  fatal(msg) {
    $('#host-error-msg').textContent = msg;
    showSub('view-host', 'host-error');
  }

  onConnection(conn) {
    conn.on('data', d => this.onMessage(conn, d));
    conn.on('close', () => {
      if (this.players.delete(conn.connectionId)) {
        if (this.phase === 'lobby') this.renderPlayerChips();
        if (this.phase === 'question') this.checkAllAnswered();
        if (this.phase === 'board' || this.phase === 'reveal') this.updateReadyStatus();
      }
    });
  }

  onMessage(conn, d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'join') this.handleJoin(conn, d);
    else if (d.t === 'a') this.handleAnswer(conn, d);
    else if (d.t === 'ready') this.handleReady(conn, d);
  }

  handleJoin(conn, d) {
    if (this.phase !== 'lobby') {
      conn.send({ t: 'kick', reason: 'Permainan sudah dimulai. Minta host membuat ruang baru untuk bergabung.' });
      setTimeout(() => { if (conn.open) conn.close(); }, 250);
      return;
    }
    let name = String(d.name || '').trim().slice(0, 20);
    if (!name) { conn.send({ t: 'kick', reason: 'Silakan pilih nama panggilan.' }); return; }
    const taken = new Set([...this.players.values()].map(p => p.name.toLowerCase()));
    let final = name, n = 2;
    while (taken.has(final.toLowerCase())) final = `${name.slice(0, 17)} ${n++}`;
    this.players.set(conn.connectionId, {
      conn, name: final, playerCode: /^[A-Z2-9]{8}$/.test(String(d.playerCode || '').toUpperCase()) ? String(d.playerCode).toUpperCase() : null, score: 0, streak: 0, choice: null, answerMs: 0, joinedAtQ: this.qIndex, ready: false,
    });
    conn.send({ t: 'welcome', name: final, inGame: this.phase !== 'lobby' });
    if (this.phase === 'lobby') this.renderPlayerChips();
    else if (this.phase === 'board') this.sendBoardTo(conn);
  }

  handleReady(conn, d) {
    if (!['reveal', 'board'].includes(this.phase) || d.i !== this.qIndex) return;
    const p = this.players.get(conn.connectionId);
    if (!p || p.ready) return;
    p.ready = true;
    this.updateReadyStatus();
  }

  handleAnswer(conn, d) {
    const p = this.players.get(conn.connectionId);
    if (!p || this.phase !== 'question' || d.i !== this.qIndex) return;
    if (p.choice !== null || p.joinedAtQ === this.qIndex) return;  // already answered / joined mid-question
    const rawChoices = Array.isArray(d.c) ? d.c : [d.c];
    const choices = [...new Set(rawChoices.map(Number))].sort((a, b) => a - b);
    if (!choices.length || choices.length > this.question().answers.length ||
        choices.some(choice => !Number.isInteger(choice) || choice < 0 || choice >= this.question().answers.length)) return;
    p.choice = choices;
    p.answerMs = Date.now() - this.qStartedAt;
    $('#hq-answered').textContent = this.answeredCount();
    this.checkAllAnswered();
  }

  broadcast(msg) {
    for (const p of this.players.values()) {
      if (p.conn.open) p.conn.send(msg);
    }
  }

  question() { return this.quiz.questions[this.qIndex]; }
  answeredCount() { return [...this.players.values()].filter(p => p.choice !== null).length; }

  checkAllAnswered() {
    const eligible = [...this.players.values()].filter(p => p.joinedAtQ !== this.qIndex);
    if (eligible.length && eligible.every(p => p.choice !== null)) this.endQuestion();
  }

  /* ---------- lobby ---------- */

  renderLobby() {
    this.phase = 'lobby';
    showSub('view-host', 'host-lobby');
    $('#h-pin').textContent = this.pin;
    $('#h-quiz-title').textContent = this.quiz.title;
    $('#h-url').textContent = location.host + location.pathname.replace(/index\.html$/, '');
    const qr = qrcode(0, 'M');
    qr.addData(joinUrl(this.pin));
    qr.make();
    $('#h-qr').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2 });
    this.renderPlayerChips();

    $('#h-copy-pin').onclick = async () => {
      const ok = await copyText(this.pin);
      showToast(ok ? 'PIN berhasil disalin!' : 'Tidak bisa menyalin PIN. Silakan salin manual.', ok ? 'success' : 'error');
    };
    $('#h-share').onclick = async () => {
      const url = joinUrl(this.pin);
      const message = `Ayo gabung Quiz Arena!\nPIN: ${this.pin}\nLink: ${url}`;
      if (navigator.share) {
        try { await navigator.share({ title: 'Undangan Quiz Arena', text: message, url }); }
        catch (err) { if (err.name !== 'AbortError') showToast('Gagal membagikan undangan.', 'error'); }
      } else {
        const ok = await copyText(message);
        showToast(ok ? 'Undangan disalin. Bagikan ke temanmu!' : 'Gagal menyalin undangan.', ok ? 'success' : 'error');
      }
    };

    $('#h-start').onclick = () => this.startQuestion(0);
    $('#h-players').onclick = e => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      const p = this.players.get(chip.dataset.id);
      if (p && confirm(`Keluarkan ${p.name}?`)) {
        p.conn.send({ t: 'kick', reason: 'Kamu dikeluarkan dari permainan oleh pembuat ruang.' });
        setTimeout(() => p.conn.close(), 200);
        this.players.delete(chip.dataset.id);
        this.renderPlayerChips();
      }
    };
  }

  renderPlayerChips() {
    const chips = [...this.players.entries()]
      .map(([id, p]) => `<span class="chip" data-id="${esc(id)}">${esc(p.name)}</span>`).join('');
    $('#h-players').innerHTML = chips;
    $('#h-count').textContent = this.players.size;
    $('#h-start').disabled = this.players.size === 0;
  }

  /* ---------- question flow ---------- */

  startQuestion(i) {
    this.qIndex = i;
    this.phase = 'question';
    const q = this.question();
    // Acak posisi pilihan jawaban setiap ronde; teks dan tanda benar ikut berpindah.
    for (let k = q.answers.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [q.answers[k], q.answers[j]] = [q.answers[j], q.answers[k]];
    }
    for (const p of this.players.values()) {
      p.choice = null;
      p.answerMs = 0;
      p.ready = false; // kesiapan ronde sebelumnya tidak boleh terbawa
      if (p.joinedAtQ >= i) p.joinedAtQ = i - 1;   // never exclude players from future questions
    }
    /* players who joined during the lobby are eligible immediately */
    if (i === 0) for (const p of this.players.values()) p.joinedAtQ = -1;

    if (i === 0) this.startedAt = new Date().toISOString();
    this.qStartedAt = Date.now();
    this.broadcast({
      t: 'q', i, n: this.quiz.questions.length,
      text: q.text, answers: q.answers.map(a => a.text), secs: q.time,
    });

    showSub('view-host', 'host-question');
    $('#hq-progress').textContent = `Pertanyaan ${i + 1} dari ${this.quiz.questions.length}`;
    $('#hq-text').textContent = q.text;
    $('#hq-answered').textContent = '0';
    $('#hq-grid').innerHTML = q.answers.map((a, k) => `
      <div class="answer-tile c${k}"><span class="shape">${SHAPES[k]}</span>${esc(a.text)}</div>`).join('');
    $('#hq-skip').onclick = () => this.endQuestion();

    const timerEl = $('#hq-timer');
    const endAt = this.qStartedAt + q.time * 1000;
    const tick = () => {
      const left = Math.max(0, endAt - Date.now());
      timerEl.textContent = Math.ceil(left / 1000);
      timerEl.classList.toggle('low', left < 5100);
      if (left <= 0) this.endQuestion();
    };
    tick();
    this.ticker = setInterval(tick, 100);
  }

  endQuestion() {
    if (this.phase !== 'question') return;
    this.phase = 'reveal';
    clearInterval(this.ticker);

    const q = this.question();
    const correctSet = new Set(q.answers.map((a, k) => a.correct ? k : -1).filter(k => k >= 0));
    const timeMs = q.time * 1000;
    const mult = q.points === 'double' ? 2 : q.points === 'none' ? 0 : 1;

    for (const p of this.players.values()) {
      const selectedSet = new Set(Array.isArray(p.choice) ? p.choice : []);
      const gotIt = selectedSet.size === correctSet.size &&
        [...correctSet].every(choice => selectedSet.has(choice));
      let pts = 0;
      if (gotIt) {
        p.streak++;
        const speed = 1 - Math.min(p.answerMs, timeMs) / timeMs / 2;  // Kahoot-style: 500–1000 base
        pts = Math.round(1000 * speed) * mult;
        pts += Math.min(p.streak - 1, 5) * 100 * (mult ? 1 : 0);      // streak bonus
      } else {
        p.streak = 0;
      }
      p.lastPts = pts;
      p.lastGotIt = gotIt;
      p.score += pts;
    }

    const ranked = this.ranking();
    for (const p of this.players.values()) {
      if (!p.conn.open) continue;
      p.conn.send({
        t: 'reveal',
        gotIt: p.lastGotIt,
        answered: p.choice !== null,
        correctAnswer: q.answers.filter(a => a.correct).map(a => a.text).join(' / '),
        explanation: q.explanation || '',
        points: p.lastPts,
        score: p.score,
        streak: p.streak,
        rank: ranked.indexOf(p) + 1,
        total: ranked.length,
      });
    }

    /* host reveal screen: histogram + correct answers */
    const counts = q.answers.map((_, k) => [...this.players.values()].filter(p => Array.isArray(p.choice) && p.choice.includes(k)).length);
    const max = Math.max(1, ...counts);
    $('#hr-text').textContent = q.text;
    $('#hr-histo').innerHTML = counts.map((c, k) => `
      <div class="bar-wrap">
        <span class="bar-count">${c}</span>
        <div class="bar c${k}" style="height:${Math.round(120 * c / max) + 6}px"></div>
        <span class="bar-shape">${SHAPES[k]}${correctSet.has(k) ? ' ✓' : ''}</span>
      </div>`).join('');
    $('#hr-grid').innerHTML = q.answers.map((a, k) => `
      <div class="answer-tile c${k} ${correctSet.has(k) ? '' : 'faded'}">
        <span class="shape">${SHAPES[k]}</span>${esc(a.text)}
        ${correctSet.has(k) ? '<span class="mark">✓</span>' : ''}
      </div>`).join('');
    showSub('view-host', 'host-reveal');

    clearTimeout(this.revealTimer);
    this.updateReadyStatus();
  }

  ranking() {
    return [...this.players.values()].sort((a, b) => b.score - a.score);
  }

  showScoreboard() {
    if (this.phase !== 'reveal' && this.phase !== 'board') return;
    this.phase = 'board';
    for (const p of this.players.values()) p.ready = false;
    const ranked = this.ranking().slice(0, 5);
    $('#hb-rows').innerHTML = ranked.map((p, i) => `
      <div class="board-row ${i === 0 ? 'gold' : ''}">
        <span class="rank">${i + 1}</span><span class="name">${esc(p.name)}</span>
        <span class="pts">${p.score}</span>
      </div>`).join('');
    showSub('view-host', 'host-board');
    this.broadcast({
      t: 'board',
      i: this.qIndex,
      last: this.qIndex === this.quiz.questions.length - 1,
      players: this.ranking().map(p => ({ name: p.name, score: p.score })),
    });
    this.updateReadyStatus();
  }

  sendBoardTo(conn) {
    conn.send({
      t: 'board',
      i: this.qIndex,
      last: this.qIndex === this.quiz.questions.length - 1,
      players: this.ranking().map(p => ({ name: p.name, score: p.score })),
    });
  }

  updateReadyStatus() {
    const active = [...this.players.values()].filter(p => p.conn.open);
    const ready = active.filter(p => p.ready).length;
    const status = `${ready} dari ${active.length} pemain sudah siap`;
    const hostStatus = $('#hr-ready');
    if (hostStatus) hostStatus.textContent = status;
    const boardStatus = $('#hb-ready');
    if (boardStatus) boardStatus.textContent = status;
    if (active.length && ready === active.length) {
      if (this.phase === 'reveal') {
        // Sisipkan papan skor setelah hasil jawaban, agar tempo permainan tidak terasa terburu-buru.
        this.showScoreboard();
      } else if (this.phase === 'board') {
        if (this.qIndex === this.quiz.questions.length - 1) this.showPodium();
        else this.startQuestion(this.qIndex + 1);
      }
    }
  }

  showPodium() {
    this.phase = 'end';
    const ranked = this.ranking();
    this.persistResults(ranked);
    for (const p of ranked) {
      if (p.conn.open) p.conn.send({
        t: 'end', rank: ranked.indexOf(p) + 1, total: ranked.length, score: p.score, players: ranked.map(x => ({ name: x.name, score: x.score })),
      });
    }
    const step = (p, cls, place) => p ? `
      <div class="step ${cls}">
        <span class="p-name">${esc(p.name)}</span>
        <span class="p-pts">${p.score}</span>
        <div class="block">${place}</div>
      </div>` : '';
    $('#hp-podium').innerHTML =
      step(ranked[1], 's2', '2') + step(ranked[0], 's1', '1') + step(ranked[2], 's3', '3');
    $('#hp-rest').innerHTML = ranked.slice(3).map((p, i) => `
      <div class="board-row">
        <span class="rank">${i + 4}</span><span class="name">${esc(p.name)}</span>
        <span class="pts">${p.score}</span>
      </div>`).join('');
    showSub('view-host', 'host-podium');
    $('#hp-again').onclick = () => {
      for (const p of this.players.values()) { p.score = 0; p.streak = 0; }
      this.qIndex = -1;
      this.gameId = crypto.randomUUID();
      this.startedAt = null;
      this.resultsSaved = false;
      this.renderLobby();
    };
  }

  async persistResults(ranked) {
    if (this.resultsSaved) return;
    this.resultsSaved = true;
    const uniquePlayers = new Map();
    for (const p of ranked) {
      if (p.playerCode && !uniquePlayers.has(p.playerCode)) uniquePlayers.set(p.playerCode, p);
    }
    const results = [...uniquePlayers.values()].map((p, index) => ({
      playerCode: p.playerCode,
      score: p.score,
      placement: index + 1,
    }));
    if (!results.length || !this.startedAt) return;
    try {
      await authenticatedRequest('games/complete', 'POST', {
        gameId: this.gameId,
        startedAt: this.startedAt,
        results,
      });
      showToast('Hasil pertandingan tersimpan ke leaderboard.', 'success');
    } catch (error) {
      showToast('Pertandingan selesai, tetapi hasil belum tersimpan: ' + error.message, 'error');
    }
  }

  destroy() {
    this.destroyed = true;
    clearInterval(this.ticker);
    clearTimeout(this.revealTimer);
    if (this.peer) this.peer.destroy();
  }
}
