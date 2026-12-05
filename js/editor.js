'use strict';

/* Quiz editor. Edits `edQuiz` in place and auto-saves to localStorage on every change. */
let edQuiz = null;
let edIndex = 0;

function renderEditor(quizId) {
  edQuiz = getQuiz(quizId);
  if (!edQuiz) { location.hash = 'library'; return; }
  edIndex = 0;
  showView('view-editor');
  $('#ed-title').value = edQuiz.title;
  edRenderTabs();
  edRenderQuestion();
}

function edSave() {
  if (edQuiz) upsertQuiz(edQuiz);
}

function edRenderTabs() {
  $('#ed-qlist').innerHTML = edQuiz.questions.map((q, i) => `
    <button class="q-tab ${i === edIndex ? 'sel' : ''}" data-i="${i}">
      <small>${i + 1}</small>${esc(q.text.trim() || 'Pertanyaan tanpa judul')}
    </button>`).join('');
}

function edRenderQuestion() {
  const q = edQuiz.questions[edIndex];
  if (!q) return;
  $('#ed-qlabel').textContent = `Pertanyaan ${edIndex + 1} dari ${edQuiz.questions.length}`;
  $('#ed-qtext').value = q.text;
  $('#ed-qtime').value = String(q.time);
  $('#ed-qpoints').value = q.points;
  $('#ed-explanation').value = q.explanation || '';
  $('#ed-explanation').value = q.explanation || '';
  $('#ed-answers').innerHTML = q.answers.map((a, i) => `
    <div class="ans-row" data-i="${i}">
      <div class="ans-swatch c${i}">${SHAPES[i]}</div>
      <input type="text" maxlength="100" placeholder="Jawaban ${i + 1}${i >= 2 ? ' (opsional)' : ''}" value="${esc(a.text)}">
      <input type="checkbox" title="Jawaban benar" aria-label="Tandai jawaban ${i + 1} sebagai benar" ${a.correct ? 'checked' : ''}>
      ${q.answers.length > 2 ? '<button class="btn sm" data-act="rm" title="Hapus">✕</button>' : ''}
    </div>`).join('');
  $('#ed-adda').style.display = q.answers.length < 4 ? '' : 'none';
}

const MIXED_QUESTION_BANK = [
  { text: 'Dalam Mobile Legends, berapa pemain dalam satu tim klasik?', answers: ['3', '4', '5', '6'], correct: 2, explanation: 'Mode klasik Mobile Legends dimainkan oleh dua tim, dan setiap tim terdiri dari lima pemain.' },
  { text: 'Hewan apa yang punya tiga jantung?', answers: ['Gurita', 'Kucing', 'Kuda', 'Kupu-kupu'], correct: 0, explanation: 'Gurita memiliki tiga jantung: dua memompa darah ke insang dan satu memompa darah ke seluruh tubuh.' },
  { text: 'Apa nama makanan khas Jepang berupa nasi berbumbu cuka dengan topping?', answers: ['Kimchi', 'Sushi', 'Rendang', 'Taco'], correct: 1, explanation: 'Sushi adalah hidangan Jepang yang umumnya menggunakan nasi bercuka, sering disajikan bersama ikan, sayuran, atau bahan lainnya.' },
  { text: 'Jika kamu menyalakan mode pesawat, fungsi utama apa yang dinonaktifkan?', answers: ['Kamera', 'Koneksi seluler', 'Senter', 'Kalkulator'], correct: 1, explanation: 'Mode pesawat terutama mematikan koneksi radio seluler. Pada banyak perangkat, Wi-Fi dan Bluetooth dapat dinyalakan kembali secara manual.' },
  { text: 'Planet yang terkenal dengan cincin besarnya adalah…', answers: ['Mars', 'Venus', 'Saturnus', 'Merkurius'], correct: 2, explanation: 'Saturnus terkenal dengan sistem cincinnya yang besar dan terang, tersusun terutama dari partikel es dan batuan.' },
  { text: 'Apa yang biasanya terjadi jika es batu dibiarkan di meja pada suhu ruang?', answers: ['Menguap langsung', 'Mencair', 'Membeku lebih keras', 'Berubah jadi pasir'], correct: 1, explanation: 'Pada suhu ruang, es menerima panas dari lingkungan dan berubah wujud dari padat menjadi cair. Proses ini disebut mencair.' },
  { text: 'Di game Minecraft, bahan utama untuk membuat obor adalah…', answers: ['Tongkat dan arang/batu bara', 'Air dan pasir', 'Besi dan kaca', 'Daun dan tanah'], correct: 0, explanation: 'Obor di Minecraft dibuat menggunakan tongkat dan batu bara atau arang.' },
  { text: 'Mana yang termasuk buah, secara botani?', answers: ['Wortel', 'Kentang', 'Tomat', 'Bayam'], correct: 2, explanation: 'Secara botani, tomat termasuk buah karena berkembang dari ovarium bunga dan mengandung biji.' },
  { text: 'Berapa sisi yang dimiliki sebuah segitiga?', answers: ['2', '3', '4', '5'], correct: 1, explanation: 'Segitiga adalah bangun datar yang memiliki tiga sisi dan tiga sudut.' },
  { text: 'Apa sebutan suara kucing dalam bahasa Indonesia?', answers: ['Menggonggong', 'Mengeong', 'Meringkik', 'Berkotek'], correct: 1, explanation: 'Suara kucing dalam bahasa Indonesia biasa ditulis sebagai \'meong\' atau disebut mengeong.' },
  { text: 'Benda apa yang sering disebut punya “mata” tetapi tidak bisa melihat?', answers: ['Jarum', 'Buku', 'Gelas', 'Sepatu'], correct: 0, explanation: 'Mata jarum adalah lubang kecil di ujung jarum untuk memasukkan benang, bukan organ penglihatan.' },
  { text: 'Apa bahan utama pembuatan tempe?', answers: ['Kedelai', 'Singkong', 'Jagung', 'Kacang hijau'], correct: 0, explanation: 'Tempe dibuat melalui fermentasi kedelai dengan bantuan kapang, terutama Rhizopus.' },
  { text: 'Jika sekarang pukul 14.00, tiga jam kemudian pukul…', answers: ['15.00', '16.00', '17.00', '18.00'], correct: 2, explanation: 'Jika pukul 14.00 ditambah tiga jam, waktunya menjadi pukul 17.00.' },
  { text: 'Karakter ikonik yang dikenal memakai topi jerami di One Piece adalah…', answers: ['Zoro', 'Sanji', 'Monkey D. Luffy', 'Usopp'], correct: 2, explanation: 'Monkey D. Luffy adalah tokoh utama One Piece yang dikenal memakai topi jerami.' },
  { text: 'Apa nama alat untuk melihat benda sangat kecil?', answers: ['Teleskop', 'Mikroskop', 'Periskop', 'Kompas'], correct: 1, explanation: 'Mikroskop digunakan untuk mengamati objek yang sangat kecil sehingga tampak lebih besar.' },
  { text: 'Negara asal pizza yang dikenal sekarang adalah…', answers: ['Italia', 'Brasil', 'Mesir', 'Kanada'], correct: 0, explanation: 'Pizza modern yang dikenal luas berasal dari Italia, khususnya Napoli.' },
  { text: 'Dalam sepak bola, satu tim memainkan berapa pemain di lapangan pada awal pertandingan?', answers: ['9', '10', '11', '12'], correct: 2, explanation: 'Pada pertandingan sepak bola standar, setiap tim memulai permainan dengan sebelas pemain di lapangan.' },
  { text: 'Apa yang menjadi sumber energi utama bagi Bumi?', answers: ['Bulan', 'Matahari', 'Mars', 'Angin'], correct: 1, explanation: 'Matahari merupakan sumber energi utama bagi Bumi, memberikan cahaya dan panas yang mendukung banyak proses alam.' },
  { text: 'Teka-teki: semakin banyak diambil, semakin besar jadinya. Apakah itu?', answers: ['Lubang', 'Batu', 'Pohon', 'Bayangan'], correct: 0, explanation: 'Jawabannya adalah lubang. Semakin banyak tanah yang diambil, semakin besar lubang yang terbentuk.' },
  { text: 'Aplikasi yang umum dipakai untuk navigasi dan melihat peta adalah…', answers: ['Google Maps', 'Kalkulator', 'Catatan', 'Galeri'], correct: 0, explanation: 'Google Maps adalah layanan peta digital yang membantu mencari lokasi, melihat rute, dan mendapatkan petunjuk arah.' },
];

function edAddMixedQuestions() {
  if (!edQuiz) return;
  const bank = MIXED_QUESTION_BANK
    .map(item => ({ ...item, answers: item.answers.map((text, i) => ({ text, correct: i === item.correct })), time: 20, points: 'standard' }));
  for (let i = bank.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bank[i], bank[j]] = [bank[j], bank[i]];
  }
  const existing = new Set(edQuiz.questions.map(q => q.text.trim().toLowerCase()));
  const fresh = bank.filter(q => !existing.has(q.text.trim().toLowerCase()));
  if (!fresh.length) {
    showToast('Semua soal campuran ini sudah ada di kuis.', 'info');
    return;
  }
  edQuiz.questions.push(...fresh);
  edIndex = edQuiz.questions.length - 1;
  edSave();
  edRenderTabs();
  edRenderQuestion();
  showToast(fresh.length + ' soal campuran berhasil ditambahkan!', 'success');
}

function initEditorEvents() {
  $('#ed-title').addEventListener('input', e => {
    if (!edQuiz) return;
    edQuiz.title = e.target.value;
    edSave();
  });

  $('#ed-qlist').addEventListener('click', e => {
    const tab = e.target.closest('.q-tab');
    if (!tab) return;
    edIndex = +tab.dataset.i;
    edRenderTabs();
    edRenderQuestion();
  });

  $('#ed-add-mix').addEventListener('click', edAddMixedQuestions);

  $('#ed-addq').addEventListener('click', () => {
    edQuiz.questions.push(blankQuestion());
    edIndex = edQuiz.questions.length - 1;
    edSave(); edRenderTabs(); edRenderQuestion();
  });

  $('#ed-qtext').addEventListener('input', e => {
    edQuiz.questions[edIndex].text = e.target.value;
    edSave(); edRenderTabs();
  });
  $('#ed-qtime').addEventListener('change', e => {
    edQuiz.questions[edIndex].time = +e.target.value;
    edSave();
  });
  $('#ed-qpoints').addEventListener('change', e => {
    edQuiz.questions[edIndex].points = e.target.value;
    edSave();
  });
  $('#ed-explanation').addEventListener('input', e => {
    edQuiz.questions[edIndex].explanation = e.target.value;
    edSave();
  });

  $('#ed-answers').addEventListener('input', e => {
    const row = e.target.closest('.ans-row');
    if (!row || e.target.type !== 'text') return;
    const a = edQuiz.questions[edIndex].answers[+row.dataset.i];
    a.text = e.target.value;
    edSave();
  });
  $('#ed-answers').addEventListener('change', e => {
    const row = e.target.closest('.ans-row');
    if (!row || e.target.type !== 'checkbox') return;
    const a = edQuiz.questions[edIndex].answers[+row.dataset.i];
    a.correct = e.target.checked;
    edSave();
  });
  $('#ed-answers').addEventListener('click', e => {
    const btn = e.target.closest('button[data-act="rm"]');
    if (!btn) return;
    const row = btn.closest('.ans-row');
    edQuiz.questions[edIndex].answers.splice(+row.dataset.i, 1);
    edSave(); edRenderQuestion();
  });
  $('#ed-adda').addEventListener('click', () => {
    const q = edQuiz.questions[edIndex];
    if (q.answers.length < 4) q.answers.push({ text: '', correct: false });
    edSave(); edRenderQuestion();
  });

  $('#ed-qup').addEventListener('click', () => edMoveQuestion(-1));
  $('#ed-qdown').addEventListener('click', () => edMoveQuestion(1));
  $('#ed-qdup').addEventListener('click', () => {
    const copy = JSON.parse(JSON.stringify(edQuiz.questions[edIndex]));
    edQuiz.questions.splice(edIndex + 1, 0, copy);
    edIndex++;
    edSave(); edRenderTabs(); edRenderQuestion();
  });
  $('#ed-qdel').addEventListener('click', () => {
    if (edQuiz.questions.length === 1) {
      edQuiz.questions[0] = blankQuestion();
    } else {
      edQuiz.questions.splice(edIndex, 1);
      edIndex = Math.min(edIndex, edQuiz.questions.length - 1);
    }
    edSave(); edRenderTabs(); edRenderQuestion();
  });

  $('#ed-export').addEventListener('click', () => exportQuiz(edQuiz));
  $('#ed-host').addEventListener('click', () => { location.hash = 'host/' + edQuiz.id; });
}

function edMoveQuestion(dir) {
  const to = edIndex + dir;
  if (to < 0 || to >= edQuiz.questions.length) return;
  const [q] = edQuiz.questions.splice(edIndex, 1);
  edQuiz.questions.splice(to, 0, q);
  edIndex = to;
  edSave(); edRenderTabs(); edRenderQuestion();
}
