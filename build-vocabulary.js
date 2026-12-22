// Run with Node after updating vocab-raw.txt and tmp/pdfs/pinyin.tsv.
const fs = require('fs');
const path = require('path');
const root = __dirname;
const raw = fs.readFileSync(path.join(root, 'vocab-raw.txt'), 'utf8');
const pinyinRows = fs.readFileSync(path.join(root, 'pinyin.tsv'), 'utf8').trim().split('\n');
const pinyin = new Map(pinyinRows.map(line => line.split('\t')));
const overrides = {
  '种': 'zhòng', '目的地': 'mù dì dì', '咳嗽': 'ké sou', '咳': 'ké',
  '地址': 'dì zhǐ', '差别': 'chā bié', '受不了': 'shòu bù liǎo',
  '熟': 'shú / shóu', '收拾': 'shōu shi', '热闹': 'rè nao',
  '客气': 'kè qi', '袋子': 'dài zi', '肚子': 'dù zi',
  '力气': 'lì qi', '厉害': 'lì hai', '帽子': 'mào zi',
  '日子': 'rì zi', '小伙子': 'xiǎo huǒ zi', '暖和': 'nuǎn huo',
  '一下': 'yí xià', '来得及': 'lái de jí'
};
const pages = {
  1: [2, 4, 6, 8], 2: [13, 15, 17, 19], 3: [24, 26, 28, 30],
  4: [36, 38, 40, 42], 5: [49, 51, 52, 54], 6: [60, 62, 64, 66],
  7: [72, 74, 76, 78], 8: [84, 86, 88, 90], 9: [96, 98, 100, 102],
  10: [108, 111, 113, 115]
};
let book, section, sourceIndex = 0;
const lessons = [];
for (const line of raw.split(/\r?\n/)) {
  if (!line.trim()) continue;
  if (line.startsWith('## ')) {
    const [number, title, russian] = line.slice(3).split('|');
    book = { number: +number, title, russian, sections: [] };
    lessons.push(book);
    section = undefined;
  } else if (line.startsWith('### ')) {
    const number = +line.slice(4);
    section = { number, page: pages[book.number][number - 1], words: [] };
    book.sections.push(section);
  } else {
    const [hanzi, translation] = line.split('|');
    if (!book || !section || !hanzi || !translation || !pinyin.has(hanzi)) throw Error('Bad row: ' + line);
    const lessonOrder = book.sections.reduce((sum, item) => sum + item.words.length, 0) + 1;
    const word = { id: `4a-${book.number}-${section.number}-${section.words.length + 1}`, hanzi,
      pinyin: overrides[hanzi] || pinyin.get(hanzi), translation, lesson: book.number,
      text: section.number, page: section.page, lessonOrder, order: ++sourceIndex };
    section.words.push(word);
  }
}
const counts = lessons.map(l => l.sections.reduce((sum, s) => sum + s.words.length, 0));
const expected = [40, 37, 40, 39, 38, 39, 39, 38, 40, 41];
if (JSON.stringify(counts) !== JSON.stringify(expected)) throw Error('Counts differ: ' + counts);
for (const line of fs.readFileSync(path.join(root, 'proper-nouns.txt'), 'utf8').trim().split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [lessonNumber, textNumber, page, hanzi, pronunciation, translation] = line.split('|');
  const lesson = lessons[Number(lessonNumber) - 1];
  const section = lesson.sections[Number(textNumber) - 1];
  section.words.push({ id: `4a-${lessonNumber}-${textNumber}-proper-${section.words.filter(word => word.proper).length + 1}`,
    hanzi, pinyin: pronunciation, translation, lesson: Number(lessonNumber), text: Number(textNumber),
    page: Number(page), proper: true });
}
sourceIndex = 0;
for (const lesson of lessons) for (const section of lesson.sections) for (const word of section.words) word.order = ++sourceIndex;
fs.writeFileSync(path.join(root, 'vocabulary.js'), 'const textbook4A = ' + JSON.stringify(lessons, null, 2) + ';\n');
console.log(`Built ${sourceIndex} cards: ${expected.reduce((a,b)=>a+b,0)} numbered words and ${sourceIndex-391} proper nouns.`);
