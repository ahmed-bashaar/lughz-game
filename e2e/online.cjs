const { chromium } = require('playwright');
const out = (process.argv[2] || '.');
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const mk = async (tag) => {
    const ctx = await b.newContext({ viewport: { width: 1200, height: 800 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(tag + ': ' + e.message));
    p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errs.push(tag + ' console: ' + m.text()));
    return { ctx, p };
  };
  const name = async (p, n) => { await p.fill('.modal input', n); await p.click('.modal button.primary'); };
  const A = await mk('A');
  await A.p.goto('http://localhost:4173/');
  await A.p.click('.lang');
  await A.p.click('text=Host a game');
  await name(A.p, 'Amal');
  const code = (await A.p.textContent('.code b')).trim();
  console.log('code', code);
  const B = await mk('B'), C = await mk('C');
  for (const [X, n] of [[B, 'Badr'], [C, 'Camila']]) {
    await X.p.goto('http://localhost:4173/?room=' + code);
    await name(X.p, n);
  }
  await A.p.waitForFunction(() => document.querySelectorAll('.members li.on').length === 3, null, { timeout: 15000 });
  console.log('3 members online');
  await A.p.click('.card:has-text("Banafsaj"), .card:has-text("بنفسج")');
  await B.p.click('.card:has-text("قرمز")');
  await C.p.click('.card:has-text("فيروز")');
  await A.p.waitForSelector('button.big:not([disabled])');
  await A.p.click('button.big');
  for (const X of [A, B, C]) await X.p.waitForFunction(() => document.querySelectorAll('.panel .cards .card').length >= 6, null, { timeout: 20000 });
  const hands = [];
  for (const X of [A, B, C]) hands.push(await X.p.$$eval('.panel > .cards .card span', (e) => e.map((x) => x.textContent)));
  console.log('hands', JSON.stringify(hands));
  // B (Qurmuz) has first turn
  await B.p.click('text=ارمِ النرد');
  await B.p.waitForFunction(() => /🎲/.test(document.querySelector('.status')?.textContent ?? ''), null, { timeout: 10000 });
  console.log('B status:', await B.p.textContent('.status'));
  await B.p.screenshot({ path: out + '/net-b.png' });
  // Host drops
  await A.ctx.close();
  await B.p.waitForFunction(() => [...document.querySelectorAll('.members li')].some((li) => li.textContent.includes('Badr') && li.textContent.includes('المضيف')), null, { timeout: 15000 });
  console.log('B became host');
  console.log('errors', errs.filter((e) => !/rejected intent/.test(e)));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
