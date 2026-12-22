const fs = require('fs');
const path = require('path');
const root = __dirname;
const source = JSON.parse(fs.readFileSync(path.join(root, 'vocab3-source.json'), 'utf8'));
const translations = JSON.parse(fs.readFileSync(path.join(root, 'vocab3-translations.json'), 'utf8'));
const pinyin = JSON.parse(fs.readFileSync(path.join(root, 'vocab3-pinyin.json'), 'utf8'));
const pinyinOverrides = {
  '还': 'huán', '脏': 'zāng', '银行': 'yín háng', '干': 'gān', '干净': 'gān jìng', '得': 'de',
  '认得': 'rèn de', '懂得': 'dǒng de', '种': 'zhǒng', '着急': 'zháo jí', '几乎': 'jī hū',
  '假期': 'jià qī', '放假': 'fàng jià', '请假': 'qǐng jià', '了解': 'liǎo jiě',
  '地点': 'dì diǎn', '地方': 'dì fang', '地图': 'dì tú', '外地': 'wài dì', '草地': 'cǎo dì',
  '箱子': 'xiāng zi', '房子': 'fáng zi', '筷子': 'kuài zi', '勺子': 'sháo zi',
  '裙子': 'qún zi', '盘子': 'pán zi', '句子': 'jù zi', '叶子': 'yè zi', '屋子': 'wū zi',
  '竹子': 'zhú zi', '怎么': 'zěn me', '别的': 'bié de',
  '一定': 'yí dìng', '一样': 'yí yàng', '一共': 'yí gòng', '一边': 'yì biān',
  '一会儿': 'yí huìr', '一块儿': 'yí kuàir', '聊天儿': 'liáo tiānr',
  '北京南站': 'Běijīng nánzhàn', '奥运会': 'Ào yùn huì', '刘长春': 'Liú Chángchūn',
  '老张': 'Lǎo Zhāng', '英国': 'Yīng guó', '南京': 'Nán jīng', '黄河': 'Huáng Hé', '春节': 'Chūn jié'
};
const proper = new Map(source.properNouns.map(item => [`${item.lesson}-${item.text}-${item.hanzi}`, item]));
const cards = [];
for (const lesson of source.lessons) {
  let lessonOrder = 0;
  lesson.sections.forEach(section => {
    const key = `${lesson.number}-${section.number}`;
    const meanings = translations[key];
    if (!meanings || meanings.length !== section.words.length) {
      throw new Error(`Translation count differs in lesson ${key}: ${meanings?.length ?? 0} / ${section.words.length}`);
    }
    section.words.forEach((hanzi, index) => {
      const properData = proper.get(`${lesson.number}-${section.number}-${hanzi}`);
      const pronunciation = properData?.pinyin || pinyinOverrides[hanzi] || pinyin[hanzi];
      const translation = properData?.translation || meanings[index];
      if (!pronunciation || !translation) throw new Error(`Missing pinyin or translation: ${key} ${hanzi}`);
      cards.push({
        id: properData ? `h3-${lesson.number}-${section.number}-proper-${section.words.slice(0, index + 1).filter(word => proper.has(`${lesson.number}-${section.number}-${word}`)).length}` : `h3-${lesson.number}-${section.number}-${index + 1}`,
        hanzi,
        pinyin: pronunciation,
        translation,
        lesson: lesson.number,
        text: section.number,
        page: properData?.page || section.page,
        ...(properData ? { proper: true } : { lessonOrder: ++lessonOrder }),
        order: cards.length + 1
      });
    });
  });
}
const lessons = source.lessons.map(lesson => ({
  number: lesson.number,
  title: lesson.title,
  russian: lesson.russian,
  sections: lesson.sections.map(section => ({
    number: section.number,
    page: section.page,
    words: cards.filter(word => word.lesson === lesson.number && word.text === section.number)
  }))
}));
fs.writeFileSync(path.join(root, 'vocabulary3.js'), 'const textbook3 = ' + JSON.stringify(lessons, null, 2) + ';\n');
const counts = lessons.map(item => item.sections.reduce((sum, section) => sum + section.words.length, 0));
console.log(`Built ${cards.length} HSK 3 cards from ${lessons.length} lessons. Counts: ${counts.join(', ')}.`);
