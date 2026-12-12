import { FEMALE, type Card, type Suspect } from './game/data';

export type Lang = 'ar' | 'en';

// Arabic first. In English, suspects keep their names (transliterated); weapons and rooms are translated.
const NAMES: Record<Card, [string, string]> = {
  qurmuz: ['قرمز', 'Qurmuz'],
  kahraman: ['كهرمان', 'Kahraman'],
  lulu: ['لؤلؤ', 'Lulu'],
  zumurrud: ['زمرد', 'Zumurrud'],
  fayruz: ['فيروز', 'Fayruz'],
  banafsaj: ['بنفسج', 'Banafsaj'],
  khanjar: ['خنجر', 'Dagger'],
  dallah: ['دلّة', 'Coffee Pot'],
  shamadan: ['شمعدان', 'Candlestick'],
  habl: ['حبل', 'Rope'],
  sayf: ['سيف', 'Sword'],
  samm: ['سم', 'Poison'],
  maktaba: ['المكتبة', 'Library'],
  majlis: ['المجلس', 'Sitting Room'],
  diwan: ['الديوان', 'Reception Hall'],
  bustan: ['البستان', 'Garden'],
  sahn: ['الصحن', 'Courtyard'],
  qaa: ['قاعة الطعام', 'Dining Hall'],
  matbakh: ['المطبخ', 'Kitchen'],
  makhzan: ['المخزن', 'Storeroom'],
  sath: ['السطح', 'Rooftop'],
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
  passage: ['النفق السري', 'Trapdoor tunnel'],
  suggest: ['اقتراح', 'Suggest'],
  accuse: ['اتهام', 'Accuse'],
  end: ['إنهاء الدور', 'End turn'],
  show: ['أظهر', 'Show'],
  youHaveNone: ['ليس معك أيٌّ منها', 'You have none of these', 'ليس معكِ أيٌّ منها'],
  youShowed: ['أظهرتَ {c}', 'You showed {c}', 'أظهرتِ {c}'],
  hand: ['أوراقك', 'Your cards'],
  notes: ['الملاحظات', 'Notes'],
  log: ['السجل', 'Log'],
  suspects: ['المشتبه بهم', 'Suspects'],
  weapons: ['الأدوات', 'Weapons'],
  rooms: ['الغرف', 'Rooms'],
  passTo: ['أعطِ الجهاز إلى', 'Pass the device to'],
  ready: ['أنا جاهز', "I'm ready"],
  board2d: ['لوحة مسطحة', 'Flat board'],
  board3d: ['لوحة مجسّمة', '3D board'],
  ok: ['حسنًا', 'OK'],
  envelope: ['في الظرف', 'In the envelope'],
  notebook: ['دفتر المحقق', 'Detective notebook'],
  noteHint: ['انقر خانة لتدوين ملاحظة أو رقم، وانقر اسم البطاقة لشطبها أو تطويقها', 'Tap a box for a mark or a number; tap a card\'s name to strike or circle it'],
  noteAuto: ['من اللعبة', 'From the game'],
  noteMine: ['بطاقتك', 'Your card'],
  noteName: ['شطب أو تطويق', 'Strike or circle'],
  noteErase: ['مسح', 'Erase'],
  noteHas: ['معه', 'Holds it'],
  noteNo: ['ليست معه', 'Not held'],
  noteMaybe: ['ربما', 'Maybe'],
  noteSure: ['مهم', 'Important'],
  rollHint: ['ارمِ النرد أو اتّهم', 'Roll the dice, or accuse'],
  actHint: ['اقترح أو اتّهم أو أنهِ دورك', 'Suggest, accuse or end your turn'],
  postHint: ['اتّهم أو أنهِ دورك', 'Accuse, or end your turn'],
  tapToSkip: ['انقر للمتابعة', 'Tap to continue'],
  heldBy: ['ورقة مع', 'held by'],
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
  hostTv: ['عرض اللوحة على هذه الشاشة', 'Show the board on this screen'],
  online: ['عبر الإنترنت', 'Online'],
  offline: ['في نفس الغرفة بلا إنترنت', 'Same room, no internet'],
  hostOffline: ['ابدأ غرفة', 'Start a room'],
  joinOffline: ['انضم بمسح الرمز', 'Join by scanning'],
  roomCode: ['رمز الغرفة', 'Room code'],
  enterCode: ['أدخل رمز الغرفة', 'Enter the room code'],
  shareHint: ['امسح الرمز أو افتح الرابط للانضمام', 'Scan or open the link to join'],
  pickCharacter: ['اختر شخصيتك', 'Pick your character'],
  waitingHost: ['بانتظار المضيف ليبدأ', 'Waiting for the host to start'],
  host: ['المضيف', 'Host'],
  display: ['شاشة', 'Screen'],
  addDevice: ['أضف جهازًا', 'Add a device'],
  addHint: ['١. امسح هذا الرمز من الجهاز الجديد  ٢. ثم امسح رمز الرد منه', '1. Scan this from the new device  2. Then scan its reply here'],
  scanOffer: ['امسح الرمز الظاهر على جهاز في الغرفة', 'Scan the code shown on a device in the room'],
  showReply: ['اعرض هذا الرمز على كاميرا ذلك الجهاز', "Show this code to that device's camera"],
  connecting: ['جارٍ الاتصال…', 'Connecting…'],
  rejoin: ['العودة إلى اللعبة', 'Back to the game'],
  yourName: ['اسمك', 'Your name'],
  leave: ['مغادرة اللعبة', 'Leave the game'],
  leaveWarn: ['ستُكشف أوراقك للجميع وتخرج من اللعبة', 'Your cards will be shown to everyone and you will be out'],
  remove: ['إخراج', 'Remove'],
  absentFor: ['غائب منذ ٥ دقائق', 'Away 5+ minutes'],
  waiting: ['بانتظار الأجهزة الأخرى…', 'Waiting for the other devices…'],
  dealing: ['جارٍ خلط الأوراق وتوزيعها…', 'Shuffling and dealing…'],
  auditTitle: ['تدقيق نهاية اللعبة', 'End-of-game check'],
  auditClean: ['لم يغش أحد ✓', 'Nobody cheated ✓'],
  auditWaiting: ['بانتظار مفاتيح جميع اللاعبين…', "Waiting for everyone's keys…"],
  cheat_pass: ['قال إنه لا يملك ورقة وهو يملكها', 'said they had no card but did'],
  cheat_refute: ['أظهر ورقة غير صحيحة', 'showed a wrong card'],
  cheat_shuffle: ['تلاعب بالخلط', 'tampered with the shuffle'],
  cheat_deal: ['تلاعب بالتوزيع', 'tampered with the deal'],
  cheat_accuse: ['كذب في نتيجة الاتهام', 'lied about an accusation'],
  cheat_missing: ['لم يكشف مفاتيحه', 'never revealed their keys'],
  openHand: ['أوراقه مكشوفة', 'Open hand'],
  ev_roll: ['{p} رمى {n}', '{p} rolled {n}', '{p} رمت {n}'],
  ev_move: ['{p} تحرّك', '{p} moved', '{p} تحرّكت'],
  ev_enter: ['{p} دخل {r}', '{p} entered the {r}', '{p} دخلت {r}'],
  ev_passage: ['{p} نزل النفق السري إلى {r}', '{p} took the trapdoor tunnel to the {r}', '{p} نزلت النفق السري إلى {r}'],
  ev_suggest: ['{p} يقترح: {s} باستخدام {w} في {r}', '{p} suggests: {s} with the {w} in the {r}', '{p} تقترح: {s} باستخدام {w} في {r}'],
  ev_pass: ['{p} لا يملك شيئًا', '{p} cannot refute', '{p} لا تملك شيئًا'],
  ev_show: ['{p} أظهر ورقة إلى {q}', '{p} showed {q} a card', '{p} أظهرت ورقة إلى {q}'],
  ev_noRefute: ['لم يستطع أحد الرد على {p}', 'Nobody could refute {p}'],
  ev_accuseRight: ['{p} اتهم {s} باستخدام {w} في {r} — وأصاب!', '{p} accused {s} with the {w} in the {r}, and was right!', '{p} اتهمت {s} باستخدام {w} في {r} — وأصابت!'],
  ev_accuseWrong: ['{p} اتهم {s} باستخدام {w} في {r} — وأخطأ', '{p} accused {s} with the {w} in the {r}, and was wrong', '{p} اتهمت {s} باستخدام {w} في {r} — وأخطأت'],
  whoWhatWhere: ['من الفاعل؟ بأي أداة؟ وأين؟', 'Who did it? With what? Where?'],
  stampAccuse: ['اتهام!', 'Accused!'],
  ev_accusing: ['{p} يتّهم: {s} باستخدام {w} في {r}', '{p} accuses: {s} with the {w} in the {r}', '{p} تتّهم: {s} باستخدام {w} في {r}'],
  ev_solved: ['أصاب {p} وحلّ اللغز!', '{p} was right, and solved the mystery!', 'أصابت {p} وحلّت اللغز!'],
  ev_wrongOut: ['أخطأ {p} وخرج من اللعبة', '{p} was wrong, and is out of the game', 'أخطأت {p} وخرجت من اللعبة'],
  intro: ['وقعت جريمة في الدار… من الفاعل، وبأي أداة، وفي أي غرفة؟', 'A crime in the house… who did it, with what, and where?'],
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

/** `who` is the line's subject: Arabic lines take the feminine form (the third entry) for women. */
export const fmt = (k: Key, v: Record<string, string | number>, who?: Suspect) =>
  ((lang === 'ar' && who && FEMALE.has(who) && (T[k] as readonly string[])[2]) || t(k)).replace(/\{(\w)\}/g, (_, x) => String(v[x] ?? ''));
