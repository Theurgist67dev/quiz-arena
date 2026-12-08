'use strict';

/* Quiz editor. Edits `edQuiz` in place and auto-saves to localStorage on every change. */
let edQuiz = null;
let edIndex = 0;

function renderEditor(quizId) {
  edQuiz = getQuiz(quizId);
  if (!edQuiz) { location.hash = 'library'; return; }
  edRefreshLegacyExplanations();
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
  { text: 'Dalam Mobile Legends, berapa pemain dalam satu tim klasik?', answers: ['3', '4', '5', '6'], correct: 2, explanation: 'Dalam mode klasik 5 lawan 5, lima pemain harus bekerja sama mengisi peran seperti tank, mage, dan marksman. Karena itu, satu tim berisi lima pemain.' },
  { text: 'Hewan apa yang punya tiga jantung?', answers: ['Gurita', 'Kucing', 'Kuda', 'Kupu-kupu'], correct: 0, explanation: 'Gurita memiliki tiga jantung karena dua jantung mengalirkan darah ke insang untuk mengambil oksigen, sedangkan jantung ketiga mengirim darah beroksigen ke seluruh tubuh.' },
  { text: 'Apa nama makanan khas Jepang berupa nasi berbumbu cuka dengan topping?', answers: ['Kimchi', 'Sushi', 'Rendang', 'Taco'], correct: 1, explanation: 'Ciri utama sushi adalah nasinya yang dibumbui cuka. Ikan mentah memang sering menjadi topping, tetapi sushi juga bisa memakai telur, sayuran, atau bahan matang.' },
  { text: 'Jika kamu menyalakan mode pesawat, fungsi utama apa yang dinonaktifkan?', answers: ['Kamera', 'Koneksi seluler', 'Senter', 'Kalkulator'], correct: 1, explanation: 'Ponsel mengaktifkan mode pesawat untuk menghentikan pemancar radio seluler yang digunakan untuk terhubung ke jaringan operator. Karena itu, panggilan dan data seluler terputus; Wi-Fi atau Bluetooth pada banyak ponsel bisa diaktifkan lagi secara manual.' },
  { text: 'Planet apa yang dikenal sebagai Planet Merah?', answers: ['Venus', 'Mars', 'Jupiter', 'Merkurius'], correct: 1, explanation: 'Mars tampak kemerahan karena permukaannya kaya akan oksida besi, yaitu senyawa besi yang juga dikenal sebagai karat. Debu berwarna merah kecokelatan ini membuat Mars terlihat berbeda dari kebanyakan planet lain.' },
  { text: 'Planet yang terkenal dengan cincin besarnya adalah…', answers: ['Mars', 'Venus', 'Saturnus', 'Merkurius'], correct: 2, explanation: 'Cincin Saturnus terlihat sangat mencolok karena tersusun dari sangat banyak pecahan es dan batuan yang mengorbit planet tersebut. Planet lain juga dapat memiliki cincin, tetapi cincin Saturnus paling mudah dikenali.' },
  { text: 'Apa yang biasanya terjadi jika es batu dibiarkan di meja pada suhu ruang?', answers: ['Menguap langsung', 'Mencair', 'Membeku lebih keras', 'Berubah jadi pasir'], correct: 1, explanation: 'Suhu ruang biasanya lebih tinggi daripada titik beku air. Es menyerap energi panas dari udara dan meja di sekitarnya, sehingga susunan padatnya berubah menjadi air cair; perubahan wujud ini disebut mencair.' },
  { text: 'Di game Minecraft, bahan utama untuk membuat obor adalah…', answers: ['Tongkat dan arang/batu bara', 'Air dan pasir', 'Besi dan kaca', 'Daun dan tanah'], correct: 0, explanation: 'Dalam resep Minecraft, tongkat diletakkan di bawah batu bara atau arang pada crafting grid. Kombinasi itu menghasilkan obor yang dapat menerangi area gelap dan membantu mencegah monster muncul di tempat terang.' },
  { text: 'Mana yang termasuk buah, secara botani?', answers: ['Wortel', 'Kentang', 'Tomat', 'Bayam'], correct: 2, explanation: 'Dalam ilmu botani, buah terbentuk dari bagian bunga yang berkembang setelah pembuahan dan biasanya mengandung biji. Tomat memenuhi ciri tersebut, meskipun dalam kegiatan memasak sering diperlakukan sebagai sayuran.' },
  { text: 'Berapa sisi yang dimiliki sebuah segitiga?', answers: ['2', '3', '4', '5'], correct: 1, explanation: 'Awalan \'tri-\' berarti tiga. Karena itu, segitiga memiliki tiga ruas garis sebagai sisi dan tiga titik sudut; jumlah sudut dalamnya selalu 180 derajat pada geometri datar.' },
  { text: 'Apa sebutan suara kucing dalam bahasa Indonesia?', answers: ['Menggonggong', 'Mengeong', 'Meringkik', 'Berkotek'], correct: 1, explanation: 'Kucing mengeluarkan suara vokal yang dalam bahasa Indonesia ditirukan sebagai \'meong\'. Kata kerja untuk mengeluarkan suara itu adalah mengeong, berbeda dari anjing yang menggonggong.' },
  { text: 'Benda apa yang sering disebut punya “mata” tetapi tidak bisa melihat?', answers: ['Jarum', 'Buku', 'Gelas', 'Sepatu'], correct: 0, explanation: 'Istilah \'mata\' pada jarum merupakan penggunaan kata secara kiasan. Bagian itu adalah lubang kecil tempat benang dimasukkan agar jarum dapat digunakan untuk menjahit.' },
  { text: 'Apa bahan utama pembuatan tempe?', answers: ['Kedelai', 'Singkong', 'Jagung', 'Kacang hijau'], correct: 0, explanation: 'Kedelai yang telah diolah dicampur ragi tempe berisi kapang Rhizopus. Jaringan kapang tumbuh mengikat biji kedelai menjadi padat sekaligus menghasilkan rasa dan aroma khas tempe.' },
  { text: 'Jika sekarang pukul 14.00, tiga jam kemudian pukul…', answers: ['15.00', '16.00', '17.00', '18.00'], correct: 2, explanation: 'Hitung maju satu jam dari 14.00 menjadi 15.00, satu jam lagi 16.00, lalu satu jam lagi 17.00. Jadi, tiga jam setelah pukul 14.00 adalah pukul 17.00.' },
  { text: 'Karakter ikonik yang dikenal memakai topi jerami di One Piece adalah…', answers: ['Zoro', 'Sanji', 'Monkey D. Luffy', 'Usopp'], correct: 2, explanation: 'Topi jerami adalah benda yang sangat lekat dengan Luffy dan menjadi asal julukan kelompoknya, Bajak Laut Topi Jerami. Karena ciri khas itu, Luffy mudah dikenali dalam cerita One Piece.' },
  { text: 'Apa nama alat untuk melihat benda sangat kecil?', answers: ['Teleskop', 'Mikroskop', 'Periskop', 'Kompas'], correct: 1, explanation: 'Mikroskop memakai sistem lensa untuk memperbesar bayangan benda yang terlalu kecil dilihat jelas oleh mata, misalnya sel atau mikroorganisme. Teleskop justru digunakan untuk mengamati objek yang sangat jauh.' },
  { text: 'Negara asal pizza yang dikenal sekarang adalah…', answers: ['Italia', 'Brasil', 'Mesir', 'Kanada'], correct: 0, explanation: 'Kota Napoli di Italia dikenal sebagai tempat berkembangnya pizza modern berbentuk bundar dengan adonan pipih, saus tomat, dan topping. Dari sana, pizza menyebar dan berkembang menjadi banyak variasi di seluruh dunia.' },
  { text: 'Dalam sepak bola, satu tim memainkan berapa pemain di lapangan pada awal pertandingan?', answers: ['9', '10', '11', '12'], correct: 2, explanation: 'Aturan sepak bola menetapkan setiap tim bermain dengan maksimal sebelas pemain di lapangan, termasuk satu penjaga gawang. Itulah sebabnya pertandingan standar dikenal sebagai sebelas lawan sebelas.' },
  { text: 'Apa yang menjadi sumber energi utama bagi Bumi?', answers: ['Bulan', 'Matahari', 'Mars', 'Angin'], correct: 1, explanation: 'Cahaya Matahari menghangatkan permukaan Bumi dan menggerakkan banyak proses alam, termasuk penguapan air dan fotosintesis pada tumbuhan. Karena itu, energi Matahari menjadi sumber utama bagi sebagian besar kehidupan dan cuaca di Bumi.' },
  { text: 'Teka-teki: semakin banyak diambil, semakin besar jadinya. Apakah itu?', answers: ['Lubang', 'Batu', 'Pohon', 'Bayangan'], correct: 0, explanation: 'Ketika tanah atau bahan di dalam suatu lubang diambil, ruang kosong yang tersisa menjadi lebih lebar atau dalam. Jadi, benda yang \'membesar\' saat semakin banyak diambil adalah lubang.' },
  { text: 'Aplikasi yang umum dipakai untuk navigasi dan melihat peta adalah…', answers: ['Google Maps', 'Kalkulator', 'Catatan', 'Galeri'], correct: 0, explanation: 'Google Maps menggabungkan peta digital dan data lokasi untuk membantu pengguna menemukan tempat serta memilih rute perjalanan. Aplikasi kalkulator atau galeri tidak memiliki fungsi navigasi tersebut.' },
];


/* Refresh explanations in previously saved quizzes when their questions match
   the built-in mixed bank. Custom questions are left untouched. */
function edRefreshLegacyExplanations() {
  if (!edQuiz || !Array.isArray(edQuiz.questions)) return;
  const bankByQuestion = new Map(
    MIXED_QUESTION_BANK.map(item => [item.text.trim().toLowerCase(), item])
  );
  let changed = false;
  for (const q of edQuiz.questions) {
    const item = bankByQuestion.get(String(q.text || '').trim().toLowerCase());
    if (!item) continue;
    const sameAnswers = Array.isArray(q.answers) &&
      q.answers.length === item.answers.length &&
      q.answers.every((a, i) => String(a.text || '').trim() === item.answers[i]);
    if (!sameAnswers) continue;
    if (q.explanation !== item.explanation) {
      q.explanation = item.explanation;
      changed = true;
    }
  }
  if (changed) edSave();
}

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
