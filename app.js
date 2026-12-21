const lessons = textbook4A;
const allWords = lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words));
const validIds = new Set(allWords.map(word => word.id));
const $ = id => document.getElementById(id);
const storageKey = 'zizi-progress-v2';
let saved;
try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { saved = {}; }
const state = {
  known: [...new Set((saved.known || []).filter(id => validIds.has(id)))],
  review: [...new Set((saved.review || []).filter(id => validIds.has(id)))]
};
let selectedLesson = null;
let mode = 'learn';
let queue = [];
let index = 0;
let revealed = false;

function normalize(value) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function save() {
  localStorage.setItem(storageKey, JSON.stringify(state));
  updateStats();
  renderLessons();
}
function updateStats() {
  $('knownCount').textContent = state.known.length;
  $('reviewCount').textContent = state.review.length;
  $('reviewBadge').textContent = state.review.length;
  $('totalCount').textContent = allWords.length;
}
function show(view) {
  document.querySelectorAll('.view').forEach(element => element.classList.toggle('active', element.id === view));
  $('navHome').classList.toggle('selected', view !== 'review');
  $('navReview').classList.toggle('selected', view === 'review');
  window.scrollTo(0, 0);
}
function renderBooks() {
  $('bookList').innerHTML = `
    <div class="book-card unavailable" aria-label="Учебник HSK 3: ожидается файл с текстом">
      <span class="book-cover orange"><span class="cover-hsk">新HSK</span><span class="cover-level">3</span><span class="cover-small">教程 · COURSE</span></span>
      <span class="book-info"><strong>新 HSK 教程 3</strong><small>New HSK Course 3</small><span class="book-count">Ждём полный учебник для точного списка слов</span></span>
    </div>
    <button class="book-card" id="open4A">
      <span class="book-cover"><span class="cover-hsk">新HSK</span><span class="cover-level">4</span><span class="cover-small">教程 · COURSE</span></span>
      <span class="book-info"><strong>新 HSK 教程 4 上</strong><small>New HSK Course 4A · первая часть</small><span class="book-count">10 уроков · ${allWords.length} карточки</span></span><span class="book-arrow">→</span>
    </button>`;
  $('open4A').onclick = openBook;
}
function renderLessons() {
  $('lessonList').innerHTML = lessons.map(lesson => {
    const words = lesson.sections.flatMap(section => section.words);
    const known = words.filter(word => state.known.includes(word.id)).length;
    return `<button class="lesson-card" data-lesson="${lesson.number}">
      <span class="lesson-number">${String(lesson.number).padStart(2, '0')}</span>
      <span class="lesson-info"><strong>${lesson.title}</strong><small>${lesson.russian}</small><span>${words.length} слов · знаю ${known}</span></span>
      <span class="lesson-arrow">→</span></button>`;
  }).join('');
  document.querySelectorAll('[data-lesson]').forEach(button => {
    button.onclick = () => startSession(Number(button.dataset.lesson));
  });
}
function openBook() {
  $('deckBookLabel').textContent = 'NEW HSK COURSE 4A';
  $('deckTitle').textContent = 'Уроки';
  $('deckSubtitle').textContent = `${allWords.length} карточки · 10 уроков · 4 текста в каждом`;
  $('lessonOverview').hidden = false;
  $('studyPanel').hidden = true;
  renderLessons();
  show('deck');
}
function startSession(lessonNumber = null, nextMode = 'learn') {
  selectedLesson = lessonNumber;
  mode = nextMode;
  const lesson = lessons.find(item => item.number === lessonNumber);
  $('deckBookLabel').textContent = mode === 'review' ? 'ПОВТОРЕНИЕ' : 'NEW HSK COURSE 4A';
  $('deckTitle').textContent = mode === 'review' ? 'Повторение' : lesson ? `Урок ${lesson.number}` : 'Все слова';
  $('deckSubtitle').textContent = mode === 'review' ? 'Слова, которые ты отметил для повторения' : lesson ? `${lesson.title} · ${lesson.russian}` : 'Слова всех десяти уроков по порядку';
  $('lessonOverview').hidden = true;
  $('studyPanel').hidden = false;
  $('textFilter').innerHTML = '<option value="0">Все тексты</option>' + [1,2,3,4].map(number => `<option value="${number}">Текст ${number}</option>`).join('');
  $('textFilter').value = '0';
  $('searchInput').value = '';
  makeQueue();
  show('deck');
}
function makeQueue() {
  const text = Number($('textFilter').value);
  const query = normalize($('searchInput').value.trim());
  queue = allWords.filter(word =>
    (selectedLesson === null || word.lesson === selectedLesson) &&
    (mode !== 'review' || state.review.includes(word.id)) &&
    (!text || word.text === text) &&
    (!query || normalize(`${word.hanzi} ${word.pinyin} ${word.translation}`).includes(query))
  );
  index = 0;
  renderCard();
}
function renderCard() {
  const word = queue[index];
  revealed = false;
  $('cardBack').hidden = true;
  document.querySelector('.card-front').hidden = false;
  $('audioBtn').hidden = !word;
  $('cardActions').hidden = !word;
  $('restartBtn').hidden = index < queue.length || queue.length === 0;
  if (!queue.length) {
    $('cardLesson').textContent = '';
    $('hanzi').textContent = '—';
    $('tapHint').textContent = mode === 'review' && !state.review.length ? 'Пока нет слов для повторения' : 'По этому фильтру слов нет';
    $('cardProgress').textContent = '0 карточек';
    $('cardSource').textContent = '';
    return;
  }
  if (!word) {
    $('cardLesson').textContent = 'Готово';
    $('hanzi').textContent = '✓';
    $('tapHint').textContent = 'Сессия завершена';
    $('cardProgress').textContent = `${queue.length} из ${queue.length}`;
    $('cardSource').textContent = '';
    return;
  }
  $('tapHint').textContent = 'нажми, чтобы увидеть ответ';
  $('cardLesson').textContent = word.proper ? `Урок ${word.lesson} · текст ${word.text} · имя собственное` : `Урок ${word.lesson} · текст ${word.text} · № ${word.lessonOrder}`;
  $('hanzi').textContent = word.hanzi;
  $('pinyin').textContent = word.pinyin;
  $('translation').textContent = word.translation;
  $('example').textContent = `Источник: New HSK Course 4A, стр. ${String(word.page).padStart(3, '0')}`;
  $('cardProgress').textContent = `Карточка ${index + 1} из ${queue.length}`;
  $('cardSource').textContent = `Текст ${word.text} · стр. ${String(word.page).padStart(3, '0')}`;
}
function flip() {
  if (!queue[index]) return;
  revealed = !revealed;
  document.querySelector('.card-front').hidden = revealed;
  $('cardBack').hidden = !revealed;
}
function answer(kind) {
  const word = queue[index];
  if (!word) return;
  for (const list of [state.known, state.review]) {
    const at = list.indexOf(word.id);
    if (at >= 0) list.splice(at, 1);
  }
  state[kind].push(word.id);
  save();
  index += 1;
  renderCard();
}
function progress() {
  $('progressPanel').innerHTML = lessons.map(lesson => {
    const words = lesson.sections.flatMap(section => section.words);
    const known = words.filter(word => state.known.includes(word.id)).length;
    const review = words.filter(word => state.review.includes(word.id)).length;
    return `<div class="progress-book"><strong>Урок ${lesson.number} · ${lesson.title}</strong><div class="progress-line"><span style="width:${100 * known / words.length}%"></span></div><small>Знаю ${known} из ${words.length} · повторить ${review}</small></div>`;
  }).join('');
  show('progress');
}
$('flashcard').onclick = flip;
$('flashcard').onkeydown = event => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); flip(); }
};
$('knowBtn').onclick = () => answer('known');
$('unsureBtn').onclick = () => answer('review');
$('restartBtn').onclick = makeQueue;
$('startAll').onclick = () => startSession();
$('textFilter').onchange = makeQueue;
$('searchInput').oninput = makeQueue;
$('backHome').onclick = () => show('home');
$('backLessons').onclick = openBook;
$('progressOpen').onclick = progress;
$('progressBack').onclick = () => show('home');
$('navHome').onclick = () => show('home');
$('navReview').onclick = () => startSession(null, 'review');
$('audioBtn').onclick = event => {
  event.stopPropagation();
  const word = queue[index];
  if (!word || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(word.hanzi);
  speech.lang = 'zh-CN';
  speechSynthesis.speak(speech);
};
renderBooks();
renderLessons();
updateStats();
