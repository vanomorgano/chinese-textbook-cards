const books = [
  { id: '3', lessons: textbook3, title: '新 HSK 教程 3', subtitle: 'New HSK Course 3', label: 'NEW HSK COURSE 3' },
  { id: '4a', lessons: textbook4A, title: '新 HSK 教程 4 上', subtitle: 'New HSK Course 4A · первая часть', label: 'NEW HSK COURSE 4A' }
];

const allBookWords = books.flatMap(book => book.lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words)));
const validIds = new Set(allBookWords.map(word => word.id));
const bookByWordId = new Map(books.flatMap(book => book.lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words.map(word => [word.id, book])))));
const $ = id => document.getElementById(id);
const storageKey = 'zizi-progress-v3';
const oldStorageKey = 'zizi-progress-v2';
const reviewIntervals = [1, 3, 7, 14, 30, 60, 90].map(days => days * 24 * 60 * 60 * 1000);
const againDelay = 10 * 60 * 1000;
const defaultGoal = 10;
const cardSwipeExitDuration = 260;
const cardEnterDuration = 220;

function readStorage() {
  for (const key of [storageKey, oldStorageKey]) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || 'null');
      if (value && typeof value === 'object') return value;
    } catch { /* damaged local data should not prevent the app from opening */ }
  }
  return {};
}

const saved = readStorage();
const knownIds = [...new Set((Array.isArray(saved.known) ? saved.known : []).filter(id => validIds.has(id)))];
const srs = saved.srs && typeof saved.srs === 'object' ? { ...saved.srs } : {};
for (const id of Object.keys(srs)) if (!validIds.has(id)) delete srs[id];
for (const id of (Array.isArray(saved.review) ? saved.review : [])) {
  if (validIds.has(id) && !srs[id]) srs[id] = { stage: 0, dueAt: 0, lapses: 0 };
}
// Old “Знаю” marks stay visible as learned words and enter the first review interval.
for (const id of knownIds) {
  if (!srs[id]) srs[id] = { stage: 1, dueAt: Date.now() + reviewIntervals[0], lapses: 0 };
}
const today = () => new Date().toLocaleDateString('sv-SE');
const state = {
  known: knownIds,
  srs,
  writing: saved.writing && typeof saved.writing === 'object' ? { ...saved.writing } : {},
  dailyDate: saved.dailyDate === today() ? today() : today(),
  dailyWords: saved.dailyDate === today() && Array.isArray(saved.dailyWords) ? [...new Set(saved.dailyWords.filter(id => validIds.has(id)))] : [],
  goal: Number.isInteger(saved.goal) && saved.goal >= 1 && saved.goal <= 100 ? saved.goal : defaultGoal
};

let activeBook = books[1];
let lessons = activeBook.lessons;
let allWords = lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words));
let selectedLesson = null;
let mode = 'learn';
let queue = [];
let sessionStartWords = [];
let index = 0;
let revealed = false;
let cardGesture = null;
let cardExitAnimating = false;
let ignoreCardClickUntil = 0;
let cardEnterTimer = 0;
let repeatCounts = new Map();
let sessionStats = { remembered: 0, again: 0 };
let writer = null;
let writerLoadPromise = null;
let writerLoadToken = 0;
let writingChars = [];
let writingIndex = 0;
let writingWord = null;
let writingMistakes = 0;
let activeGrammarBook = '3';
let grammarRendered = false;
let grammarLoadPromise = null;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function normalize(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function due(word, at = Date.now()) {
  const record = state.srs[word.id];
  return Boolean(record && Number(record.dueAt) <= at);
}
function dueWords(words = allBookWords) {
  return words.filter(word => due(word));
}
function learnedCount(words) {
  return words.filter(word => state.known.includes(word.id)).length;
}
function writeState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
function updateStats() {
  if (state.dailyDate !== today()) {
    state.dailyDate = today();
    state.dailyWords = [];
  }
  const totalKnown = learnedCount(allBookWords);
  const dueCount = dueWords().length;
  const percent = allBookWords.length ? Math.round(totalKnown / allBookWords.length * 100) : 0;
  $('knownCount').textContent = totalKnown;
  $('totalCount').textContent = allBookWords.length;
  $('dueCount').textContent = dueCount;
  $('reviewBadge').textContent = dueCount;
  $('overallPercent').textContent = `${percent}%`;
  $('overallRing').style.setProperty('--progress', `${percent * 3.6}deg`);
  $('overallTitle').textContent = percent >= 100 ? 'Все слова изучены' : totalKnown ? `Продолжим: ${100 - percent}% осталось` : 'Начни с первого урока';
  $('todayProgress').textContent = `${state.dailyWords.length} из ${state.goal} новых слов`;
  $('sessionProgressBar').style.width = queue.length ? `${Math.min(100, index / queue.length * 100)}%` : '0%';
  renderBooks();
  if (lessons.length) renderLessons();
}
function save() {
  $('storageNotice').hidden = writeState();
  updateStats();
}

function show(view) {
  const studyOpen = view === 'deck' && !$('studyPanel').hidden;
  if (studyOpen) window.scrollTo(0, 0);
  document.documentElement.classList.toggle('study-lock', studyOpen);
  document.body.classList.toggle('study-lock', studyOpen);
  document.querySelectorAll('.view').forEach(element => element.classList.toggle('active', element.id === view));
  $('navHome').classList.toggle('selected', view === 'home' || (view === 'deck' && mode !== 'review'));
  $('navReview').classList.toggle('selected', view === 'deck' && mode === 'review');
  $('navGrammar').classList.toggle('selected', view === 'grammar');
  $('navProgress').classList.toggle('selected', view === 'progress');
  if (!studyOpen) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderBooks() {
  $('bookList').innerHTML = books.map(book => {
    const words = book.lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words));
    const learned = learnedCount(words);
    const percent = words.length ? Math.round(learned / words.length * 100) : 0;
    const coverClass = book.id === '3' ? 'cover-three' : 'cover-four';
    const level = book.id === '3' ? '3' : '4';
    const part = book.id === '3' ? '' : '<small class="cover-part">上 · A</small>';
    return `<button class="book-card" data-book="${book.id}">
      <span class="book-cover ${coverClass}" aria-hidden="true"><span class="cover-shine"></span><span class="cover-hsk">新HSK</span><span class="cover-level">${level}</span>${part}<span class="cover-small">教程</span></span>
      <span class="book-info"><span class="eyebrow">${escapeHtml(book.label)}</span><strong>${escapeHtml(book.title)}</strong><small>${escapeHtml(book.subtitle)}</small><span class="book-count">${book.lessons.length} уроков · ${words.length} слов</span><span class="book-progress-mini"><i style="width:${percent}%"></i></span><span class="book-progress-text">${learned} из ${words.length} изучено</span></span><span class="book-arrow" aria-hidden="true">↗</span>
    </button>`;
  }).join('');
  document.querySelectorAll('[data-book]').forEach(button => button.onclick = () => openBook(button.dataset.book));
}

function renderLessons() {
  if (!$('lessonList')) return;
  $('lessonCountLabel').textContent = `${lessons.length} уроков`;
  const dueBook = dueWords(allWords).length;
  const knownBook = learnedCount(allWords);
  const percent = allWords.length ? Math.round(knownBook / allWords.length * 100) : 0;
  $('bookProgressCard').innerHTML = `<div class="book-progress-top"><span>ПРОГРЕСС УЧЕБНИКА</span><strong>${percent}%</strong></div><div class="book-progress-track"><i style="width:${percent}%"></i></div><div class="book-progress-bottom"><span>${knownBook} из ${allWords.length} изучено</span><span>${dueBook} к повторению</span></div>`;
  $('startAll').querySelector('small').textContent = dueBook ? `${dueBook} повторов · затем новые слова по порядку` : `Новые слова по порядку · цель ${state.goal} в день`;
  $('lessonList').innerHTML = lessons.map(lesson => {
    const words = lesson.sections.flatMap(section => section.words);
    const known = learnedCount(words);
    const dueInLesson = dueWords(words).length;
    const percentDone = words.length ? Math.round(known / words.length * 100) : 0;
    return `<button class="lesson-card" data-lesson="${lesson.number}">
      <span class="lesson-number">${String(lesson.number).padStart(2, '0')}</span>
      <span class="lesson-info"><span class="lesson-title-line"><strong>${escapeHtml(lesson.title)}</strong><span class="lesson-arrow">↗</span></span><small>${escapeHtml(lesson.russian)}</small><span class="lesson-meta">${words.length} слов <b>·</b> ${known} изучено ${dueInLesson ? `<b>·</b> <em>${dueInLesson} повторить</em>` : ''}</span><span class="lesson-progress"><i style="width:${percentDone}%"></i></span></span>
    </button>`;
  }).join('');
  document.querySelectorAll('[data-lesson]').forEach(button => button.onclick = () => openLesson(Number(button.dataset.lesson)));
}

function lessonWords(lesson) {
  return lesson.sections.flatMap(section => section.words);
}

function wordNumberInLesson(word) {
  const lesson = lessons.find(item => item.number === word.lesson);
  return lesson ? lessonWords(lesson).findIndex(item => item.id === word.id) + 1 : 0;
}

function openLesson(lessonNumber) {
  const lesson = lessons.find(item => item.number === lessonNumber);
  if (!lesson) return;
  selectedLesson = lessonNumber;
  $('deckBookLabel').textContent = activeBook.label;
  $('deckTitle').textContent = `Урок ${lesson.number}`;
  $('deckSubtitle').textContent = `${lesson.title} · ${lesson.russian}`;
  $('lessonCatalog').hidden = true;
  $('lessonDetail').hidden = false;
  $('lessonOverview').hidden = false;
  $('studyPanel').hidden = true;
  $('lessonWordSearch').value = '';
  renderLessonWords();
  show('deck');
}

function renderLessonWords() {
  const lesson = lessons.find(item => item.number === selectedLesson);
  if (!lesson) return;
  const words = lessonWords(lesson);
  const query = normalize($('lessonWordSearch').value.trim());
  const filtered = words.filter(word => matchesSearch(word, query));
  $('lessonWordCount').textContent = query ? `${filtered.length} из ${words.length} слов` : `${words.length} слов · порядок учебника`;
  $('lessonWordList').innerHTML = filtered.length ? filtered.map(word => {
    const status = due(word)
      ? '<span class="lesson-word-status due">К повтору</span>'
      : state.known.includes(word.id)
        ? '<span class="lesson-word-status learned">Изучено</span>'
        : state.srs[word.id]
          ? '<span class="lesson-word-status learning">В изучении</span>'
          : '<span class="lesson-word-status new">Новое</span>';
    return `<button class="lesson-word-row" type="button" data-word-id="${escapeHtml(word.id)}">
      <span class="lesson-word-number">${String(wordNumberInLesson(word)).padStart(2, '0')}</span>
      <span class="lesson-word-copy"><strong lang="zh-Hans">${escapeHtml(word.hanzi)}</strong><span>${escapeHtml(word.pinyin)}</span><small>${escapeHtml(word.translation)}</small></span>
      <span class="lesson-word-tail">${status}<span class="lesson-word-arrow" aria-hidden="true">→</span></span>
    </button>`;
  }).join('') : '<div class="empty-state"><span>⌕</span><h3>Слово не найдено</h3><p>Попробуй другой иероглиф, пиньинь или перевод.</p></div>';
  document.querySelectorAll('[data-word-id]').forEach(button => button.onclick = () => startSession(selectedLesson, 'learn', button.dataset.wordId));
}

function openBook(bookId = activeBook.id) {
  activeBook = books.find(book => book.id === bookId) || books[1];
  lessons = activeBook.lessons;
  allWords = lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words));
  selectedLesson = null;
  mode = 'learn';
  $('deckBookLabel').textContent = activeBook.label;
  $('deckTitle').textContent = 'Уроки';
  $('deckSubtitle').textContent = `${allWords.length} слов · порядок учебника сохранён`;
  $('lessonCatalog').hidden = false;
  $('lessonDetail').hidden = true;
  $('lessonOverview').hidden = false;
  $('studyPanel').hidden = true;
  renderLessons();
  show('deck');
}

function scopedWords() {
  const source = mode === 'review' ? allBookWords : allWords;
  return source.filter(word => selectedLesson === null || word.lesson === selectedLesson);
}
function matchesSearch(word, query) {
  return !query || normalize(`${word.hanzi} ${word.pinyin} ${word.translation}`).includes(query);
}
function makeQueue(startWordId = null) {
  const query = normalize($('searchInput').value.trim());
  const words = scopedWords().filter(word => matchesSearch(word, query));
  if (startWordId) {
    const startIndex = words.findIndex(word => word.id === startWordId);
    queue = startIndex >= 0 ? words.slice(startIndex) : [];
  } else if (mode === 'review') {
    queue = words.filter(word => due(word));
  } else {
    const review = words.filter(word => due(word));
    const newWords = words.filter(word => !state.known.includes(word.id) && !state.srs[word.id]);
    const remaining = Math.max(0, state.goal - state.dailyWords.length);
    queue = [...review, ...newWords.slice(0, remaining)];
  }
  sessionStartWords = [...queue];
  index = 0;
  repeatCounts = new Map();
  sessionStats = { remembered: 0, again: 0 };
  $('sessionProgressBar').style.width = '0%';
  renderCard();
}

function startSession(lessonNumber = null, nextMode = 'learn', startWordId = null) {
  selectedLesson = lessonNumber;
  mode = nextMode;
  const lesson = lessons.find(item => item.number === lessonNumber);
  $('deckBookLabel').textContent = mode === 'review' ? 'ПОВТОРЕНИЕ' : activeBook.label;
  $('deckTitle').textContent = mode === 'review' ? 'Повторение' : lesson ? `Урок ${lesson.number}` : 'Все слова';
  $('deckSubtitle').textContent = mode === 'review' ? 'Сначала слова, срок повтора которых наступил' : lesson ? `${lesson.title} · ${lesson.russian}` : `Порядок слов из ${activeBook.title}`;
  $('sessionEyebrow').textContent = mode === 'review' ? 'ПОВТОРЕНИЕ' : lesson ? `УРОК ${lesson.number}` : activeBook.label;
  $('sessionTitle').textContent = mode === 'review' ? 'Карточки к повторению' : lesson ? `Урок ${lesson.number}` : 'Все слова';
  $('lessonOverview').hidden = true;
  $('studyPanel').hidden = false;
  $('searchInput').value = '';
  makeQueue(startWordId);
  show('deck');
}

function renderCard() {
  clearCardGesture();
  window.clearTimeout(cardEnterTimer);
  const word = queue[index];
  revealed = false;
  $('flashcard').hidden = !word;
  setCardFace(false);
  const card = $('flashcard');
  card.classList.remove('card-enter');
  $('answerPrompt').hidden = !word;
  $('cardActions').hidden = !word;
  $('sessionDone').hidden = Boolean(word);
  $('restartBtn').hidden = true;
  $('audioBtn').hidden = !word;
  if (!word) {
    $('cardProgress').textContent = queue.length ? 'Сессия завершена' : 'Нет карточек';
    $('sessionProgressBar').style.width = queue.length ? '100%' : '0%';
    if (queue.length) {
      $('sessionDone').innerHTML = `<span class="done-mark">✓</span><h3>На сегодня всё</h3><p>${sessionStats.remembered} слов отмечено «Знаю» · ${sessionStats.again} отправлено на повторение.</p><small>Слова на повтор назначены с интервалом. Прогресс сохранён в этом браузере.</small>`;
      $('restartBtn').hidden = false;
    } else {
      const text = mode === 'review'
        ? 'Сейчас нет слов, срок повтора которых наступил.'
        : state.dailyWords.length >= state.goal
          ? `Дневная цель ${state.goal} новых слов выполнена. Можно пройти повторение или вернуться завтра.`
          : 'По этому запросу нет доступных карточек. Возможно, все слова уже изучены или ждут срока повтора.';
      $('sessionDone').innerHTML = `<span class="done-mark quiet">文</span><h3>${mode === 'review' ? 'Пока нет повторов' : 'Карточки закончились'}</h3><p>${escapeHtml(text)}</p>`;
    }
    return;
  }
  $('sessionDone').hidden = true;
  $('restartBtn').hidden = true;
  $('cardLesson').textContent = `Урок ${word.lesson} · слово ${wordNumberInLesson(word)}`;
  $('hanzi').textContent = word.hanzi;
  $('pinyin').textContent = word.pinyin;
  $('translation').textContent = word.translation;
  $('cardSource').textContent = `${bookByWordId.get(word.id)?.subtitle || activeBook.subtitle} · стр. ${String(word.page).padStart(3, '0')}`;
  $('cardProgress').textContent = `${index + 1} / ${queue.length}`;
  $('sessionProgressBar').style.width = `${Math.max(4, index / queue.length * 100)}%`;
  $('tapHint').textContent = 'Нажми, чтобы открыть ответ';
  $('answerPrompt').textContent = 'Свайпни вправо — знаю · влево — не знаю';
  $('againBtn').querySelector('small').textContent = 'Через 10 минут';
  const record = state.srs[word.id];
  const nextDelay = reviewIntervals[Math.min((record?.stage || 0), reviewIntervals.length - 1)];
  $('rememberBtn').querySelector('small').textContent = `Снова через ${formatInterval(nextDelay)}`;
  if (word) {
    void card.offsetWidth;
    card.classList.add('card-enter');
    cardEnterTimer = window.setTimeout(() => card.classList.remove('card-enter'), cardEnterDuration);
  }
}

function formatInterval(milliseconds) {
  const days = Math.round(milliseconds / 86400000);
  if (days >= 60) return `${Math.round(days / 30)} мес.`;
  if (days >= 30) return '1 мес.';
  return `${days} дн.`;
}
function setCardFace(showAnswer) {
  const front = document.querySelector('.card-front');
  const back = $('cardBack');
  front.classList.toggle('is-visible', !showAnswer);
  back.classList.toggle('is-visible', showAnswer);
  front.setAttribute('aria-hidden', String(showAnswer));
  back.setAttribute('aria-hidden', String(!showAnswer));
}
function flip() {
  if (!queue[index]) return;
  revealed = !revealed;
  setCardFace(revealed);
  $('answerPrompt').hidden = false;
  $('cardActions').hidden = false;
  $('answerPrompt').textContent = revealed ? 'Выбери оценку или свайпни карточку' : 'Свайпни вправо — знаю · влево — не знаю';
  $('tapHint').textContent = revealed ? '' : 'Нажми, чтобы открыть ответ';
}

function clearCardGesture() {
  const card = $('flashcard');
  card.style.transform = '';
  card.style.opacity = '';
  card.classList.remove('dragging', 'swipe-exit-right', 'swipe-exit-left');
  cardGesture = null;
}

function beginCardGesture(event) {
  if (cardExitAnimating || !queue[index] || event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
  if (event.target.closest?.('button')) return;
  cardGesture = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, axis: null };
  $('flashcard').setPointerCapture(event.pointerId);
}

function moveCardGesture(event) {
  if (!cardGesture || cardGesture.pointerId !== event.pointerId) return;
  const dx = event.clientX - cardGesture.x;
  const dy = event.clientY - cardGesture.y;
  if (!cardGesture.axis) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
    if (Math.abs(dx) < Math.abs(dy) * .45) {
      cardGesture.axis = 'vertical';
      return;
    }
    cardGesture.axis = 'horizontal';
  }
  if (cardGesture.axis === 'vertical' && Math.abs(dx) >= 16 && Math.abs(dx) > Math.abs(dy) * .8) cardGesture.axis = 'horizontal';
  if (cardGesture.axis !== 'horizontal') return;
  if (event.cancelable) event.preventDefault();
  const card = $('flashcard');
  card.classList.add('dragging');
  const tilt = Math.max(-12, Math.min(12, dx / 18));
  const scale = 1 - Math.min(Math.abs(dx) / 180, 1) * .045;
  card.style.transform = `translateX(${dx}px) rotate(${tilt}deg) scale(${scale})`;
}

function endCardGesture(event) {
  if (!cardGesture || cardGesture.pointerId !== event.pointerId) return;
  const dx = event.clientX - cardGesture.x;
  const dy = event.clientY - cardGesture.y;
  const horizontal = cardGesture.axis === 'horizontal' && Math.abs(dx) > Math.abs(dy) * 1.2;
  const answered = horizontal && Math.abs(dx) >= 48;
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= 8) ignoreCardClickUntil = Date.now() + 450;
  if (answered) {
    const direction = dx > 0 ? 'right' : 'left';
    const kind = direction === 'right' ? 'remember' : 'again';
    const card = $('flashcard');
    cardGesture = null;
    cardExitAnimating = true;
    card.classList.remove('dragging');
    card.classList.add(`swipe-exit-${direction}`);
    const tilt = direction === 'right' ? 8 : -8;
    card.style.transform = `translateX(${direction === 'right' ? '110vw' : '-110vw'}) rotate(${tilt}deg) scale(.84)`;
    card.style.opacity = '0';
    let finished = false;
    let fallbackTimer = 0;
    const finishExit = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      card.removeEventListener('transitionend', onTransitionEnd);
      card.classList.add('swipe-reset');
      clearCardGesture();
      void card.offsetWidth;
      card.classList.remove('swipe-reset');
      cardExitAnimating = false;
      answer(kind);
    };
    const onTransitionEnd = event => {
      if (event.target === card && event.propertyName === 'transform') finishExit();
    };
    card.addEventListener('transitionend', onTransitionEnd);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    fallbackTimer = window.setTimeout(finishExit, reducedMotion ? 0 : cardSwipeExitDuration + 80);
    return;
  }
  clearCardGesture();
}

function noteNewWord(word) {
  if (state.known.includes(word.id) || state.srs[word.id]) return;
  if (state.dailyDate !== today()) {
    state.dailyDate = today();
    state.dailyWords = [];
  }
  if (!state.dailyWords.includes(word.id)) state.dailyWords.push(word.id);
}
function answer(kind) {
  if (cardExitAnimating) return;
  const word = queue[index];
  if (!word) return;
  noteNewWord(word);
  const old = state.srs[word.id] || { stage: 0, lapses: 0 };
  if (kind === 'again') {
    state.srs[word.id] = { stage: 0, dueAt: Date.now() + againDelay, lapses: (old.lapses || 0) + 1, lastAnswer: 'again', lastSeen: Date.now() };
    sessionStats.again += 1;
  } else {
    if (!state.known.includes(word.id)) state.known.push(word.id);
    const stage = Math.min((old.stage || 0) + 1, reviewIntervals.length);
    state.srs[word.id] = { stage, dueAt: Date.now() + reviewIntervals[stage - 1], lapses: old.lapses || 0, lastAnswer: 'remembered', lastSeen: Date.now() };
    sessionStats.remembered += 1;
  }
  save();
  const reinsertCount = (repeatCounts.get(word.id) || 0) + 1;
  if (kind === 'again') {
    repeatCounts.set(word.id, reinsertCount);
    index += 1;
    // Missed cards return after two more cards; the repeat queue retains textbook order.
    const insertAt = Math.min(index + 2, queue.length);
    queue.splice(insertAt, 0, word);
  } else {
    repeatCounts.set(word.id, reinsertCount);
    index += 1;
  }
  renderCard();
}
function replaySession() {
  queue = [...sessionStartWords];
  index = 0;
  repeatCounts = new Map();
  sessionStats = { remembered: 0, again: 0 };
  renderCard();
}

function progress() {
  const completedWriting = Object.keys(state.writing).filter(id => validIds.has(id) && state.writing[id]).length;
  const dueTotal = dueWords().length;
  const knownTotal = learnedCount(allBookWords);
  const progressPercent = allBookWords.length ? Math.round(knownTotal / allBookWords.length * 100) : 0;
  const goalPercent = state.goal ? Math.min(100, Math.round(state.dailyWords.length / state.goal * 100)) : 0;
  $('progressContent').innerHTML = `<section class="progress-hero" aria-label="Общий прогресс"><div class="progress-hero-ring" style="--progress:${progressPercent * 3.6}deg"><strong>${progressPercent}%</strong><small>изучено</small></div><div class="progress-hero-copy"><span class="eyebrow">ТВОИ УЧЕБНИКИ</span><h2>${knownTotal} из ${allBookWords.length} слов</h2><p>${dueTotal} слов ждут повтора</p><button class="progress-goal" id="progressGoalOpen" type="button"><span>Сегодня</span><strong>${state.dailyWords.length} / ${state.goal}</strong><i style="--goal:${goalPercent}%"></i><em>Цель на день</em></button></div></section><div class="progress-summary"><article><span>Изучено</span><strong>${knownTotal}</strong><small>из ${allBookWords.length} слов</small></article><article><span>Ждут повтора</span><strong>${dueTotal}</strong><small>по расписанию</small></article><article><span>Письмо</span><strong>${completedWriting}</strong><small>слов потренировано</small></article></div>` + books.map(book => {
    const words = book.lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words));
    const known = learnedCount(words);
    const percent = words.length ? Math.round(known / words.length * 100) : 0;
    const lessonsMarkup = book.lessons.map(lesson => {
      const lessonWords = lesson.sections.flatMap(section => section.words);
      const lessonKnown = learnedCount(lessonWords);
      const lessonDue = dueWords(lessonWords).length;
      const lessonWriting = lessonWords.filter(word => state.writing[word.id]).length;
      const lessonPercent = lessonWords.length ? Math.round(lessonKnown / lessonWords.length * 100) : 0;
      return `<article class="progress-lesson"><div class="progress-lesson-line"><strong>${String(lesson.number).padStart(2, '0')} · ${escapeHtml(lesson.title)}</strong><span>${lessonPercent}%</span></div><div class="progress-track"><i style="width:${lessonPercent}%"></i></div><small>${lessonKnown}/${lessonWords.length} изучено · ${lessonDue} к повтору · письмо ${lessonWriting}</small></article>`;
    }).join('');
    return `<section class="progress-book-section"><div class="progress-book-header"><div><span class="eyebrow">${escapeHtml(book.label)}</span><h2>${escapeHtml(book.title)}</h2></div><strong>${percent}%</strong></div><div class="progress-track large"><i style="width:${percent}%"></i></div><p class="progress-book-copy">${known} из ${words.length} изучено · ${dueWords(words).length} ждут повтора</p><div class="progress-lessons">${lessonsMarkup}</div></section>`;
  }).join('');
  $('progressGoalOpen').onclick = openGoal;
  show('progress');
}

function renderGrammar() {
  if (!Array.isArray(window.grammarPoints)) return;
  grammarRendered = true;
  const points = window.grammarPoints;
  const query = normalize($('grammarSearch').value.trim());
  const matching = points.filter(point => matchesSearch({ hanzi: point.pattern, pinyin: point.title, translation: point.explanation }, query));
  const options = [
    { id: 'all', label: 'Все учебники' },
    { id: '3', label: 'New HSK Course 3' },
    { id: '4a', label: 'New HSK Course 4A' }
  ];
  $('grammarFilter').innerHTML = options.map(option => {
    const count = matching.filter(point => option.id === 'all' || (point.book || '4a') === option.id).length;
    return `<button class="grammar-filter-chip ${activeGrammarBook === option.id ? 'active' : ''}" data-grammar-book="${option.id}" type="button">${option.label} <span>${count}</span></button>`;
  }).join('');
  const filtered = matching.filter(point => activeGrammarBook === 'all' || (point.book || '4a') === activeGrammarBook);
  $('grammarList').innerHTML = filtered.length ? filtered.map(point => `<details class="grammar-card">
    <summary><span class="grammar-index">${String(point.lesson).padStart(2, '0')}</span><span class="grammar-card-title"><strong>${escapeHtml(point.pattern)}</strong><small>Урок ${point.lesson} · ${escapeHtml(point.title)}</small></span><span class="grammar-chevron">⌄</span></summary>
    <div class="grammar-body"><p>${escapeHtml(point.explanation)}</p>${point.example ? `<div class="grammar-example"><span>ИЗ УЧЕБНИКА</span><p lang="zh-Hans">${escapeHtml(point.example)}</p>${point.translation ? `<small>${escapeHtml(point.translation)}</small>` : ''}</div>` : ''}<span class="grammar-source">${point.book === '3' ? 'New HSK Course 3' : 'New HSK Course 4A'} · урок ${point.lesson} · 小语讲堂</span></div>
  </details>`).join('') : '<div class="empty-state"><span>⌕</span><h3>Ничего не найдено</h3><p>Попробуй другое слово или перевод.</p></div>';
}

function loadGrammarData() {
  if (Array.isArray(window.grammarPoints)) return Promise.resolve();
  if (grammarLoadPromise) return grammarLoadPromise;
  grammarLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'grammar.js?v=3';
    script.async = true;
    script.onerror = () => {
      script.remove();
      reject(new Error('Не удалось загрузить грамматику.'));
    };
    script.onload = () => {
      if (Array.isArray(window.grammarPoints)) resolve();
      else {
        script.remove();
        reject(new Error('Грамматика не загрузилась.'));
      }
    };
    document.head.appendChild(script);
  }).catch(error => {
    grammarLoadPromise = null;
    throw error;
  });
  return grammarLoadPromise;
}

function openGrammar() {
  show('grammar');
  if (grammarRendered) return;
  if (Array.isArray(window.grammarPoints)) {
    renderGrammar();
    return;
  }
  $('grammarFilter').innerHTML = '';
  $('grammarList').innerHTML = '<div class="empty-state"><span>文</span><h3>Загружаем темы</h3><p>Грамматика из двух учебников появится через секунду.</p></div>';
  loadGrammarData().then(renderGrammar).catch(() => {
    $('grammarList').innerHTML = '<div class="empty-state"><span>文</span><h3>Не удалось загрузить темы</h3><p>Проверь подключение к интернету и попробуй ещё раз.</p><button class="secondary-button" id="grammarRetry" type="button">Загрузить ещё раз</button></div>';
    $('grammarRetry').onclick = openGrammar;
  });
}

function speakCurrent(event) {
  event?.stopPropagation();
  const word = queue[index];
  if (!word || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(word.hanzi);
  const voices = window.speechSynthesis.getVoices();
  const chineseVoices = voices.filter(voice => /^(zh|cmn)(-|$)/i.test(voice.lang) || /chinese|mandarin|普通话/i.test(voice.name));
  const preferred = chineseVoices.find(voice => /zh[-_]?(cn|hans)|普通话|mandarin/i.test(`${voice.lang} ${voice.name}`)) || chineseVoices[0];
  if (preferred) {
    utterance.voice = preferred;
    utterance.lang = preferred.lang;
  } else {
    utterance.lang = 'zh-CN';
  }
  utterance.rate = 0.88;
  utterance.pitch = 1;
  utterance.volume = 1;
  window.speechSynthesis.speak(utterance);
}

function loadHanziWriter() {
  if (window.HanziWriter) return Promise.resolve(window.HanziWriter);
  if (writerLoadPromise) return writerLoadPromise;
  writerLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/hanzi-writer@3.5/dist/hanzi-writer.min.js';
    script.async = true;
    script.onload = () => {
      if (window.HanziWriter) resolve(window.HanziWriter);
      else {
        script.remove();
        reject(new Error('HanziWriter не появился после загрузки.'));
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Не удалось загрузить HanziWriter.'));
    };
    document.head.appendChild(script);
  }).catch(error => {
    writerLoadPromise = null;
    throw error;
  });
  return writerLoadPromise;
}

function requestWritingModule() {
  const request = ++writerLoadToken;
  const wordId = writingWord?.id;
  $('writingRetry').hidden = true;
  $('writingReplay').hidden = true;
  $('writingDialog').classList.add('is-loading');
  $('writerTarget').innerHTML = '';
  if (!writingChars.length) {
    $('writingDialog').classList.remove('is-loading');
    $('writingFeedback').textContent = 'В этом слове нет символа для тренировки письма.';
    return;
  }
  $('writingFeedback').textContent = 'Загружаем тренировку письма…';
  loadHanziWriter().then(() => {
    if (request !== writerLoadToken || $('writingModal').hidden || writingWord?.id !== wordId) return;
    $('writingDialog').classList.remove('is-loading');
    $('writingReplay').hidden = false;
    loadWritingCharacter();
  }).catch(() => {
    if (request !== writerLoadToken || $('writingModal').hidden || writingWord?.id !== wordId) return;
    $('writingDialog').classList.remove('is-loading');
    $('writingFeedback').textContent = 'Не удалось загрузить тренировку. Проверь подключение и попробуй ещё раз.';
    $('writingRetry').hidden = false;
  });
}

function openWriting() {
  const word = queue[index];
  if (!word) return;
  writingWord = word;
  writingChars = [...word.hanzi].filter(character => /[\u3400-\u9FFF\uF900-\uFAFF]/.test(character));
  writingIndex = 0;
  writingMistakes = 0;
  $('writingWordLabel').textContent = `${word.hanzi} · ${word.pinyin} · ${word.translation}`;
  $('writingFeedback').textContent = 'Проведи пальцем или мышью по подсказке.';
  $('writingNext').hidden = true;
  $('writingRetry').hidden = true;
  $('writingNext').textContent = 'Следующий иероглиф';
  $('writingModal').hidden = false;
  document.body.classList.add('modal-open');
  requestWritingModule();
}
function loadWritingCharacter() {
  const target = $('writerTarget');
  target.innerHTML = '';
  writer = null;
  $('writingRetry').hidden = true;
  $('writingFeedback').textContent = 'Проведи пальцем или мышью по подсказке.';
  if (!writingChars.length) {
    $('writingFeedback').textContent = 'В этом слове нет символа для тренировки письма.';
    return;
  }
  if (typeof HanziWriter === 'undefined') {
    $('writingFeedback').textContent = 'Тренажёр письма не загрузился. Для него нужно подключение к интернету.';
    $('writingRetry').hidden = false;
    return;
  }
  const character = writingChars[writingIndex];
  $('writingTitle').textContent = `Иероглиф ${writingIndex + 1} из ${writingChars.length}`;
  try {
    writer = HanziWriter.create(target, character, {
      width: 250,
      height: 250,
      padding: 18,
      showOutline: true,
      showCharacter: false,
      strokeColor: '#21372d',
      outlineColor: '#d9e3d2',
      highlightColor: '#91bd69',
      drawingColor: '#304d3c',
      drawingWidth: 24,
      strokeAnimationSpeed: 1.2,
      delayBetweenStrokes: 180,
      onLoadCharDataError: () => {
        $('writingFeedback').textContent = `Не удалось загрузить порядок черт для «${character}». Проверь подключение и попробуй ещё раз.`;
        $('writingRetry').hidden = false;
      }
    });
    writer.quiz({
      onMistake: () => {
        writingMistakes += 1;
        $('writingFeedback').textContent = 'Проведи черту в направлении подсказки и продолжай по порядку.';
      },
      onCorrectStroke: (strokeData) => {
        $('writingFeedback').textContent = `Верно · черта ${strokeData.strokeNum + 1}`;
      },
      onComplete: () => {
        $('writingFeedback').textContent = writingIndex + 1 < writingChars.length ? 'Готово. Перейди к следующему иероглифу.' : 'Слово написано. Отличная практика.';
        $('writingNext').textContent = writingIndex + 1 < writingChars.length ? 'Следующий иероглиф' : 'Готово';
        $('writingNext').hidden = false;
        if (writingIndex + 1 >= writingChars.length) {
          state.writing[writingWord.id] = true;
          save();
        }
      }
    });
  } catch {
    $('writingFeedback').textContent = 'Не удалось открыть тренировку. Попробуй закрыть и открыть её ещё раз.';
  }
}
function closeWriting() {
  writerLoadToken += 1;
  $('writingModal').hidden = true;
  $('writingDialog').classList.remove('is-loading');
  document.body.classList.remove('modal-open');
  writer = null;
}

function openGoal() {
  const returnView = document.querySelector('.view.active')?.id;
  $('goalOptions').innerHTML = [5, 10, 15, 20].map(value => `<button type="button" class="goal-option ${state.goal === value ? 'active' : ''}" data-goal="${value}"><strong>${value}</strong><span>новых слов в день</span></button>`).join('');
  document.querySelectorAll('[data-goal]').forEach(button => button.onclick = () => {
    state.goal = Number(button.dataset.goal);
    save();
    closeGoal();
    if (returnView === 'progress') progress();
    else renderLessons();
  });
  $('goalModal').hidden = false;
  document.body.classList.add('modal-open');
}
function closeGoal() {
  $('goalModal').hidden = true;
  document.body.classList.remove('modal-open');
}

$('flashcard').addEventListener('pointerdown', beginCardGesture);
$('flashcard').addEventListener('pointermove', moveCardGesture);
$('flashcard').addEventListener('pointerup', endCardGesture);
$('flashcard').addEventListener('pointercancel', clearCardGesture);
$('flashcard').onclick = event => {
  if (Date.now() < ignoreCardClickUntil) { event.preventDefault(); return; }
  flip();
};
$('flashcard').onkeydown = event => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); flip(); }
};
$('againBtn').onclick = () => answer('again');
$('rememberBtn').onclick = () => answer('remember');
$('restartBtn').onclick = replaySession;
$('startAll').onclick = () => startSession();
$('startLessonCards').onclick = () => startSession(selectedLesson);
$('searchInput').oninput = () => makeQueue();
$('lessonWordSearch').oninput = renderLessonWords;
$('homeLink').onclick = event => { event.preventDefault(); show('home'); };
$('backHome').onclick = () => show('home');
$('backLessonList').onclick = () => openBook(activeBook.id);
$('backLessons').onclick = () => selectedLesson === null ? openBook(activeBook.id) : openLesson(selectedLesson);
$('progressOpen').onclick = progress;
$('homeProgressLink').onclick = progress;
$('progressBack').onclick = () => show('home');
$('navHome').onclick = () => show('home');
$('navReview').onclick = () => startSession(null, 'review');
$('navGrammar').onclick = openGrammar;
$('navProgress').onclick = progress;
$('audioBtn').onclick = speakCurrent;
$('answerAudioBtn').onclick = speakCurrent;
$('writeBtn').onclick = event => { event.stopPropagation(); openWriting(); };
$('grammarSearch').oninput = renderGrammar;
$('grammarFilter').onclick = event => {
  const button = event.target.closest('[data-grammar-book]');
  if (!button) return;
  activeGrammarBook = button.dataset.grammarBook;
  renderGrammar();
};
$('goalOpen').onclick = openGoal;
$('goalClose').onclick = closeGoal;
$('writingClose').onclick = closeWriting;
$('writingRetry').onclick = () => {
  $('writingFeedback').textContent = 'Загружаем тренировку письма…';
  if (window.HanziWriter) {
    $('writingRetry').hidden = true;
    $('writingDialog').classList.add('is-loading');
    loadWritingCharacter();
    $('writingDialog').classList.remove('is-loading');
  } else requestWritingModule();
};
$('writingReplay').onclick = () => writer?.animateCharacter();
$('writingNext').onclick = () => {
  if (writingIndex + 1 < writingChars.length) {
    writingIndex += 1;
    $('writingNext').hidden = true;
    $('writingFeedback').textContent = 'Проведи пальцем или мышью по подсказке.';
    loadWritingCharacter();
  } else closeWriting();
};
for (const [id, close] of [['writingModal', closeWriting], ['goalModal', closeGoal]]) {
  $(id).onclick = event => { if (event.target === $(id)) close(); };
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeWriting(); closeGoal(); }
});

updateStats();
