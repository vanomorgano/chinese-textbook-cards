const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...tokens) { tokens.forEach(token => this.values.add(token)); }
  remove(...tokens) { tokens.forEach(token => this.values.delete(token)); }
  contains(token) { return this.values.has(token); }
  toggle(token, force) {
    const shouldAdd = force === undefined ? !this.values.has(token) : Boolean(force);
    if (shouldAdd) this.values.add(token);
    else this.values.delete(token);
    return shouldAdd;
  }
}

class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.dataset = {};
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.classList = new FakeClassList();
    this.attributes = {};
    this.listeners = {};
    this.children = new Map();
    this.hidden = false;
    this.value = '';
    this.textContent = '';
    this.innerHTML = '';
  }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  removeEventListener(type, handler) { if (this.listeners[type] === handler) delete this.listeners[type]; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  querySelector(selector) {
    if (!this.children.has(selector)) this.children.set(selector, new FakeElement(`${this.id}:${selector}`));
    return this.children.get(selector);
  }
  setPointerCapture() {}
}

function makeStorage({ blockWrites = false } = {}) {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      if (blockWrites) throw new Error('Storage is disabled');
      values.set(key, String(value));
    }
  };
}

function loadApp({ blockWrites = false } = {}) {
  const elements = new Map();
  const getElement = id => {
    if (!elements.has(id)) elements.set(id, new FakeElement(id));
    return elements.get(id);
  };
  const document = {
    body: getElement('body'),
    documentElement: getElement('documentElement'),
    head: getElement('head'),
    getElementById: getElement,
    querySelector(selector) { return selector === '.card-front' ? getElement('cardFront') : null; },
    querySelectorAll() { return []; },
    createElement(tag) { return new FakeElement(tag); },
    addEventListener() {}
  };
  const localStorage = makeStorage({ blockWrites });
  const window = {
    setTimeout() { return 1; },
    clearTimeout() {},
    scrollTo() {}
  };
  const context = vm.createContext({ document, window, localStorage, requestAnimationFrame: callback => callback() });
  for (const file of ['vocabulary.js', 'vocabulary3.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  return { context, elements };
}

function loadTheme({ systemDark = false, stored = null, blockReads = false, blockWrites = false, readyState = 'complete' } = {}) {
  const rootElement = new FakeElement('html');
  const toggle = new FakeElement('themeToggle');
  const icon = new FakeElement('themeIcon');
  toggle.children.set('.theme-icon', icon);
  const meta = { content: '' };
  const listeners = [];
  const documentListeners = {};
  let storedValue = stored;
  const localStorage = {
    getItem() {
      if (blockReads) throw new Error('Storage is disabled');
      return storedValue;
    },
    setItem(key, value) {
      if (blockWrites) throw new Error('Storage is disabled');
      storedValue = String(value);
    }
  };
  const media = {
    matches: systemDark,
    addEventListener(type, handler) { listeners.push(handler); },
    addListener(handler) { listeners.push(handler); }
  };
  const document = {
    documentElement: rootElement,
    readyState,
    querySelector(selector) { return selector === 'meta[name="theme-color"]' ? meta : null; },
    getElementById(id) { return id === 'themeToggle' ? toggle : null; },
    addEventListener(type, handler) { documentListeners[type] = handler; }
  };
  const window = { localStorage, matchMedia: () => media };
  const context = vm.createContext({ document, window });
  const themePath = path.join(root, 'theme.js');
  const source = fs.existsSync(themePath) ? fs.readFileSync(themePath, 'utf8') : '';
  vm.runInContext(source, context, { filename: 'theme.js' });
  return { rootElement, toggle, icon, meta, listeners, media, documentListeners, readStored: () => storedValue };
}

test('study search filters cards instead of treating its input event as a word ID', () => {
  const { context, elements } = loadApp();
  const word = vm.runInContext('allWords[0]', context);
  vm.runInContext('startSession()', context);
  const input = elements.get('searchInput');
  input.value = word.hanzi;
  input.oninput({ target: input });
  const visibleIds = vm.runInContext('queue.map(word => word.id)', context);
  assert.ok(visibleIds.includes(word.id), 'the searched word remains in the study queue');
});

test('a blocked progress store does not interrupt answering a card and shows a notice', () => {
  const { context, elements } = loadApp({ blockWrites: true });
  vm.runInContext('startSession()', context);
  assert.doesNotThrow(() => vm.runInContext("answer('remember')", context));
  assert.equal(vm.runInContext('index', context), 1);
  assert.equal(elements.get('storageNotice').hidden, false);
});

test('the first theme follows the device when there is no saved choice', () => {
  const theme = loadTheme({ systemDark: true });
  assert.equal(theme.rootElement.dataset.theme, 'dark');
  assert.equal(theme.toggle.attributes['aria-pressed'], 'true');
  assert.equal(theme.meta.content, '#171c19');
});

test('the theme follows system changes until the user chooses a theme', () => {
  const theme = loadTheme({ systemDark: false });
  theme.media.matches = true;
  theme.listeners.forEach(handler => handler({ matches: true }));
  assert.equal(theme.rootElement.dataset.theme, 'dark');
  theme.media.matches = false;
  theme.listeners.forEach(handler => handler({ matches: false }));
  assert.equal(theme.rootElement.dataset.theme, 'light');
});

test('the theme toggle binds after the document is ready when loaded from the head', () => {
  const theme = loadTheme({ systemDark: true, readyState: 'loading' });
  assert.equal(theme.rootElement.dataset.theme, 'dark');
  assert.equal(theme.toggle.listeners.click, undefined);
  theme.documentListeners.DOMContentLoaded();
  assert.equal(typeof theme.toggle.listeners.click, 'function');
  theme.toggle.listeners.click();
  assert.equal(theme.rootElement.dataset.theme, 'light');
});

test('the theme button saves a manual choice and updates the document theme', () => {
  const theme = loadTheme({ systemDark: false });
  assert.equal(theme.rootElement.dataset.theme, 'light');
  theme.toggle.listeners.click();
  assert.equal(theme.rootElement.dataset.theme, 'dark');
  assert.equal(theme.readStored(), 'dark');
  assert.equal(theme.toggle.attributes['aria-pressed'], 'true');
});

test('a saved theme overrides later system changes', () => {
  const theme = loadTheme({ systemDark: true, stored: 'light' });
  assert.equal(theme.rootElement.dataset.theme, 'light');
  theme.media.matches = false;
  theme.listeners.forEach(handler => handler({ matches: false }));
  assert.equal(theme.rootElement.dataset.theme, 'light');
});

test('theme changes still work when browser storage is unavailable', () => {
  const theme = loadTheme({ blockReads: true, blockWrites: true, systemDark: false });
  assert.equal(theme.rootElement.dataset.theme, 'light');
  assert.doesNotThrow(() => theme.toggle.listeners.click());
  assert.equal(theme.rootElement.dataset.theme, 'dark');
});

test('textbook records have unique IDs and complete card fields', () => {
  const context = vm.createContext({ window: {} });
  for (const file of ['vocabulary.js', 'vocabulary3.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  const books = JSON.parse(vm.runInContext('JSON.stringify([textbook3, textbook4A])', context));
  assert.deepEqual(books.map(lessons => lessons.length), [18, 10]);
  assert.deepEqual(books.map(lessons => lessons.flatMap(lesson => lesson.sections.flatMap(section => section.words)).length), [492, 403]);
  const ids = new Set();
  for (const lessons of books) {
    for (const lesson of lessons) {
      for (const word of lesson.sections.flatMap(section => section.words)) {
        assert.ok(word.id && word.hanzi && word.pinyin && word.translation, `complete card fields in lesson ${lesson.number}`);
        assert.ok(!ids.has(word.id), `unique card ID ${word.id}`);
        ids.add(word.id);
      }
    }
  }
});

test('every app element reference resolves to a static or generated HTML ID', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const staticIds = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const references = [...app.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]);
  const generatedIds = new Set(['progressGoalOpen', 'grammarRetry']);
  const repeatedIds = staticIds.filter((id, index) => staticIds.indexOf(id) !== index);
  const missingIds = [...new Set(references)].filter(id => !staticIds.includes(id) && !generatedIds.has(id));

  assert.deepEqual(repeatedIds, [], 'static HTML IDs are unique');
  assert.deepEqual(missingIds, [], 'all static app references have HTML elements');
  for (const id of generatedIds) assert.ok(app.includes(`id="${id}"`), `${id} is created in app.js`);
});

test('dark theme overrides the light surfaces for grammar and progress cards', () => {
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  const declarations = selector => {
    const position = css.indexOf(selector);
    assert.notEqual(position, -1, `dark rule exists for ${selector}`);
    const start = css.indexOf('{', position);
    return css.slice(start, css.indexOf('}', start) + 1);
  };
  assert.match(declarations(':root[data-theme="dark"] #grammar .grammar-card'), /background:\s*var\(--card\)/);
  assert.match(declarations(':root[data-theme="dark"] #progress .progress-summary article'), /background:\s*var\(--card\)/);
  assert.match(declarations(':root[data-theme="dark"] #progress .progress-book-section'), /background:\s*var\(--card\)/);
  assert.match(declarations(':root[data-theme="dark"] #progress .progress-track'), /background:\s*#38433a/);
});

test('a swipe starts the next card when the exit transition ends', () => {
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(css, /--card-exit-duration:\s*260ms/);
  assert.match(css, /--card-enter-duration:\s*220ms/);
  assert.match(app, /const cardSwipeExitDuration = 260/);

  const { context, elements } = loadApp();
  vm.runInContext('startSession()', context);
  vm.runInContext('cardGesture = { pointerId: 7, x: 0, y: 0, axis: "horizontal" }', context);
  vm.runInContext('endCardGesture({ pointerId: 7, clientX: 100, clientY: 0 })', context);
  assert.equal(vm.runInContext('index', context), 0, 'wait for the outgoing card to finish');

  const card = elements.get('flashcard');
  assert.equal(typeof card.listeners.transitionend, 'function');
  card.listeners.transitionend({ target: card, propertyName: 'transform' });
  assert.equal(vm.runInContext('index', context), 1, 'advance immediately after the exit transition');
});
