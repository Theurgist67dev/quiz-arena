'use strict';

const SOLO_XP_KEY = 'quizarena.solo.xp.v1';
let soloRun = null;

function soloXp() {
  try { return Math.max(0, Number(localStorage.getItem(SOLO_XP_KEY)) || 0); }
  catch { return 0; }
}
function soloSetXp(value) {
  try { localStorage.setItem(SOLO_XP_KEY, String(Math.max(0, value))); } catch {}
}
function soloShuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function renderSoloPage() {
  showView('view-solo');
  const xp = soloXp();
  const xpEl = document.querySelector('#solo-xp');
  if (xpEl) xpEl.textContent = xp + ' XP';
  const root = document.querySelector('#solo-content');
  if (!root) return;
  const quizzes = getQuizzes().filter(q => Array.isArray(q.questions) && q.questions.some(item =>
    item.text && Array.isArray(item.answers) && item.answers.filter(a => a.text && a.text.trim()).length >= 2 &&
    item.answers.some(a => a.correct && a.text && a.text.trim())
  ));
  if (!quizzes.length) {
    root.innerHTML = '<div class="solo-card solo-empty"><h2>Belum ada kuis yang siap dimainkan</h2><p class="muted">Buat atau impor kuis terlebih dahulu, lalu kembali ke Latihan Solo.</p><div class="solo-actions"><button class="btn primary" id="solo-create">Buat kuis</button><button class="btn" id="solo-library">Buka kuis saya</button></div></div>';
    root.querySelector('#solo-create').onclick = () => { const q = newQuiz(); upsertQuiz(q); location.hash = 'editor/' + q.id; };
    root.querySelector('#solo-library').onclick = () => { location.hash = 'library'; };
    return;
  }
  root.innerHTML = '<div class="solo-card"><div class="solo-meta"><span>LATIHAN BEBAS</span><span>XP tersimpan di perangkat ini</span></div><h2>Siap mengasah kemampuan?</h2><p class="muted">Pilih kuis yang ingin dimainkan. Jawaban akan langsung diperiksa dan setiap soal dilengkapi pembahasan jika tersedia.</p><label for="solo-quiz-select">Pilih kuis</label><select id="solo-quiz-select" style="display:block;width:100%;padding:.8rem;margin:.5rem 0 1rem;border:2px solid #ddd;border-radius:8px"></select><label for="solo-count">Jumlah pertanyaan</label><select id="solo-count" style="display:block;width:100%;padding:.8rem;margin:.5rem 0 1rem;border:2px solid #ddd;border-radius:8px"><option value="5">5 soal</option><option value="10" selected>10 soal</option><option value="all">Semua soal</option></select><div class="solo-actions"><button class="btn primary big" id="solo-start">Mulai latihan ⚡</button></div></div>';
  const select = root.querySelector('#solo-quiz-select');
  quizzes.forEach((q,i) => { const option=document.createElement('option'); option.value=q.id; option.textContent=q.title || ('Kuis '+(i+1)); select.appendChild(option); });
  root.querySelector('#solo-start').onclick = () => {
    const quiz = quizzes.find(q => q.id === select.value);
    if (!quiz) return;
    const valid = quiz.questions.filter(q => q.text && Array.isArray(q.answers) && q.answers.filter(a => a.text && a.text.trim()).length >= 2 && q.answers.some(a => a.correct && a.text && a.text.trim()));
    const count = root.querySelector('#solo-count').value;
    soloRun = { title:quiz.title, questions:soloShuffle(valid).slice(0,count === 'all' ? valid.length : Number(count)).map(q => ({...q,answers:q.answers.filter(a=>a.text && a.text.trim())})), index:0, score:0, correct:0, selected:[], answered:false, earned:0, review:[] };
    renderSoloQuestion();
  };
}
function renderSoloQuestion() {
  const root=document.querySelector('#solo-content'), run=soloRun;
  if(!root || !run) return;
  if(run.index >= run.questions.length) { renderSoloResult(); return; }
  const q=run.questions[run.index];
  root.innerHTML='<div class="solo-card"><div class="solo-meta"><span>'+esc(run.title)+'</span><span>Soal '+(run.index+1)+' / '+run.questions.length+'</span></div><div class="solo-progress"><span style="width:'+((run.index/run.questions.length)*100)+'%"></span></div><h2 class="solo-question">'+esc(q.text)+'</h2><p class="muted">Pilih semua jawaban yang menurutmu benar.</p><div class="solo-options" id="solo-options"></div><div class="solo-actions"><button class="btn primary" id="solo-submit">Periksa jawaban</button><button class="btn" id="solo-exit">Keluar</button></div><div id="solo-feedback" aria-live="polite"></div></div>';
  const options=root.querySelector('#solo-options');
  q.answers.forEach((a,i)=>{const b=document.createElement('button');b.type='button';b.className='solo-option';b.textContent=a.text;b.dataset.index=String(i);b.onclick=()=>{if(run.answered)return;const at=run.selected.indexOf(i);if(at>=0)run.selected.splice(at,1);else run.selected.push(i);b.classList.toggle('selected',at<0);};options.appendChild(b);});
  root.querySelector('#solo-submit').onclick=()=>{
    if(run.answered)return;
    if(!run.selected.length){showToast('Pilih minimal satu jawaban.','info');return;}
    run.answered=true;
    const correct=q.answers.map((a,i)=>a.correct?i:null).filter(i=>i!==null);
    const exact=correct.length===run.selected.length && correct.every(i=>run.selected.includes(i));
    const earned=exact?10:0;
    run.score += exact?100:0; run.correct += exact?1:0; run.earned += earned;
    run.review.push({
      question: q.text,
      selected: run.selected.map(i => q.answers[i]?.text).filter(Boolean),
      correctAnswers: correct.map(i => q.answers[i]?.text).filter(Boolean),
      explanation: q.explanation || '',
      isCorrect: exact
    });
    if(earned){soloSetXp(soloXp()+earned);}
    [...options.children].forEach((b,i)=>{b.disabled=true;b.classList.remove('selected');if(correct.includes(i))b.classList.add('correct');else if(run.selected.includes(i))b.classList.add('wrong');});
    const feedback=root.querySelector('#solo-feedback');
    feedback.className='solo-feedback';
    feedback.innerHTML='<strong>'+(exact?'Benar! +10 XP 🎉':'Belum tepat. Tetap semangat!')+'</strong><p>'+esc(q.explanation || 'Belum ada pembahasan untuk soal ini.')+'</p><p class="muted">Jawaban benar: '+esc(correct.map(i=>q.answers[i].text).join(', '))+'</p>';
    root.querySelector('#solo-submit').textContent='Lanjut';
    root.querySelector('#solo-submit').onclick=()=>{run.index++;run.selected=[];run.answered=false;renderSoloQuestion();};
    const xpEl=document.querySelector('#solo-xp');if(xpEl)xpEl.textContent=soloXp()+' XP';
  };
  root.querySelector('#solo-exit').onclick=()=>{soloRun=null;renderSoloPage();};
}
function renderSoloResult() {
  const root=document.querySelector('#solo-content'), run=soloRun;
  if(!root || !run)return;
  const total=run.questions.length, percent=total?Math.round(run.correct/total*100):0;
  const reviewHtml = run.review.map((item, i) => `
    <details class="solo-review-item">
      <summary><span>${item.isCorrect ? '✅' : '❌'} Soal ${i + 1}: ${esc(item.question)}</span></summary>
      <div class="solo-review-body">
        <p><strong>Jawabanmu:</strong> ${esc(item.selected.join(', ') || 'Tidak dijawab')}</p>
        <p><strong>Jawaban benar:</strong> ${esc(item.correctAnswers.join(', '))}</p>
        <p><strong>Pembahasan:</strong> ${esc(item.explanation || 'Belum ada pembahasan untuk soal ini.')}</p>
      </div>
    </details>`).join('');
  root.innerHTML='<div class="solo-card solo-empty"><div style="font-size:3rem">🏆</div><h2>Latihan selesai!</h2><p class="muted">'+esc(run.title)+'</p><h1>'+run.score+' poin</h1><p>'+run.correct+' dari '+total+' jawaban benar ('+percent+'%)</p><p class="muted">XP diperoleh: +'+run.earned+' · Total XP: '+soloXp()+'</p><div class="solo-actions"><button class="btn primary" id="solo-again">Latihan lagi</button><button class="btn" id="solo-back">Pilih kuis lain</button></div></div><div class="solo-card solo-review"><h2>📚 Ulasan jawaban</h2><p class="muted">Buka setiap soal untuk melihat jawabanmu, kunci jawaban, dan pembahasannya.</p>'+reviewHtml+'</div>';
  root.querySelector('#solo-again').onclick=()=>{renderSoloPage();};
  root.querySelector('#solo-back').onclick=()=>{soloRun=null;renderSoloPage();};
}
