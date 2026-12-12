import type { Card } from './game/data';

export type Lang = 'ar' | 'en';

// Arabic first; English is the transliteration (or a translation for UI text).
const NAMES: Record<Card, [string, string]> = {
  qurmuz: ['قرمز', 'Qurmuz'],
  kahraman: ['كهرمان', 'Kahraman'],
  lulu: ['لؤلؤ', 'Lulu'],
  zumurrud: ['زمرد', 'Zumurrud'],
  fayruz: ['فيروز', 'Fayruz'],
  banafsaj: ['بنفسج', 'Banafsaj'],
  khanjar: ['خنجر', 'Khanjar'],
  dallah: ['دلّة', 'Dallah'],
  shamadan: ['شمعدان', "Sham'adan"],
  habl: ['حبل', 'Habl'],
  sayf: ['سيف', 'Sayf'],
  samm: ['سم', 'Samm'],
  maktaba: ['المكتبة', 'Al-Maktaba'],
  majlis: ['المجلس', 'Al-Majlis'],
  diwan: ['الديوان', 'Al-Diwan'],
  bustan: ['البستان', 'Al-Bustan'],
  sahn: ['الصحن', 'As-Sahn'],
  qaa: ['قاعة الطعام', "Qa'at At-Ta'am"],
  matbakh: ['المطبخ', 'Al-Matbakh'],
  makhzan: ['المخزن', 'Al-Makhzan'],
  sath: ['السطح', 'As-Sath'],
};

const T = {
  title: ['لغز', 'Lugz'],
  tagline: ['من؟ بماذا؟ وأين؟', 'Who? With what? Where?'],
  localGame: ['لعبة على جهاز واحد', 'One-device game'],
  hostOnline: ['استضافة لعبة', 'Host a game'],
  join: ['انضمام', 'Join'],
  players: ['اللاعبون', 'Players'],
  start: ['ابدأ', 'Start'],
  name: ['الاسم', 'Name'],
  roll: ['ارمِ النرد', 'Roll'],
  passage: ['الممر السري', 'Secret passage'],
  suggest: ['اقتراح', 'Suggest'],
  accuse: ['اتهام', 'Accuse'],
  end: ['إنهاء الدور', 'End turn'],
  show: ['أظهر', 'Show'],
  noCard: ['لا أملك أيًا منها', "I have none"],
  hand: ['أوراقك', 'Your cards'],
  notes: ['الملاحظات', 'Notes'],
  log: ['السجل', 'Log'],
  suspects: ['المشتبه بهم', 'Suspects'],
  weapons: ['الأدوات', 'Weapons'],
  rooms: ['الغرف', 'Rooms'],
  passTo: ['أعطِ الجهاز إلى', 'Pass the device to'],
  ready: ['أنا جاهز', "I'm ready"],
  ok: ['حسنًا', 'OK'],
  cancel: ['إلغاء', 'Cancel'],
  yourTurn: ['دورك', 'Your turn'],
  turnOf: ['دور', 'Turn:'],
  pickMove: ['اختر مكانًا على اللوحة', 'Pick a square on the board'],
  refuteAsk: ['هل تملك إحدى هذه الأوراق؟', 'Do you hold one of these?'],
  shownYou: ['أراك', 'showed you'],
  winner: ['الفائز', 'Winner'],
  noWinner: ['لم يفز أحد', 'Nobody won'],
  solution: ['الحل', 'Solution'],
  out: ['خارج اللعبة', 'Out'],
  accuseWarn: ['إن أخطأت تخرج من اللعبة', 'If wrong, you are out'],
  newGame: ['لعبة جديدة', 'New game'],
  ev_roll: ['{p} رمى {n}', '{p} rolled {n}'],
  ev_move: ['{p} تحرّك', '{p} moved'],
  ev_enter: ['{p} دخل {r}', '{p} entered {r}'],
  ev_passage: ['{p} عبر الممر السري إلى {r}', '{p} took the passage to {r}'],
  ev_suggest: ['{p} يقترح: {s} باستخدام {w} في {r}', '{p} suggests: {s} with the {w} in {r}'],
  ev_pass: ['{p} لا يملك شيئًا', '{p} cannot refute'],
  ev_show: ['{p} أظهر ورقة إلى {q}', '{p} showed {q} a card'],
  ev_noRefute: ['لم يستطع أحد الرد على {p}', 'Nobody could refute {p}'],
  ev_accuseRight: ['{p} اتهم {s} باستخدام {w} في {r} — وأصاب!', '{p} accused {s} with the {w} in {r}, and was right!'],
  ev_accuseWrong: ['{p} اتهم {s} باستخدام {w} في {r} — وأخطأ', '{p} accused {s} with the {w} in {r}, and was wrong'],
  ev_end: ['انتهى دور {p}', "{p}'s turn ended"],
  ev_over: ['انتهت اللعبة', 'Game over'],
} as const;

export type Key = keyof typeof T;

let lang: Lang = (localStorage.getItem('lang') as Lang) || 'ar';

export const getLang = () => lang;
export function setLang(l: Lang) {
  lang = l;
  localStorage.setItem('lang', l);
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
}
setLang(lang);

const i = () => (lang === 'ar' ? 0 : 1);
export const t = (k: Key) => T[k][i()];
export const nameOf = (c: Card) => NAMES[c][i()];
/** Both forms, current language first: "بنفسج · Banafsaj". */
export const fullName = (c: Card) => (lang === 'ar' ? `${NAMES[c][0]} · ${NAMES[c][1]}` : `${NAMES[c][1]} · ${NAMES[c][0]}`);

export const fmt = (k: Key, v: Record<string, string | number>) =>
  t(k).replace(/\{(\w)\}/g, (_, x) => String(v[x] ?? ''));
