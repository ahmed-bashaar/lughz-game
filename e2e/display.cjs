// Layout B: a screen hosts and shows the board; two phones play as controllers.
const { chromium, devices } = require('playwright');
const out = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const mk = async (tag, opts) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(tag + ': ' + e.message));
    return { ctx, p };
  };
  const name = async (p, n) => { await p.fill('.modal input', n); await p.click('.modal button.primary'); };
  const TV = await mk('TV', { viewport: { width: 1600, height: 900 } });
  await TV.p.goto('http://localhost:4173/');
  await TV.p.click('.menu button:has-text("عرض اللوحة على هذه الشاشة") >> nth=0');
  await name(TV.p, 'TV');
  const code = (await TV.p.textContent('.code b')).trim();
  await TV.p.screenshot({ path: out + '/tv-lobby.png' });
  const P1 = await mk('P1', devices['Pixel 7']), P2 = await mk('P2', devices['Pixel 7']);
  for (const [X, n, s] of [[P1, 'Huda', 'زمرد'], [P2, 'Omar', 'كهرمان']]) {
    await X.p.goto('http://localhost:4173/?room=' + code);
    await name(X.p, n);
    await X.p.click(`.card:has-text("${s}")`);
  }
  await TV.p.waitForSelector('button.big:not([disabled])', { timeout: 15000 });
  await TV.p.click('button.big');
  await TV.p.waitForSelector('.display-title', { timeout: 20000 });
  for (const X of [P1, P2]) await X.p.waitForFunction(() => document.querySelectorAll('.panel > .cards .card').length >= 9, null, { timeout: 20000 });
  const hidden = await P1.p.evaluate(() => getComputedStyle(document.querySelector('.board-wrap')).display);
  console.log('phone board hidden while not moving:', hidden === 'none');
  // Kahraman (Omar) goes first in suspect order.
  await P2.p.click('text=ارمِ النرد');
  await P2.p.waitForFunction(() => document.querySelector('.game.moving') || /🎲/.test(document.querySelector('.status').textContent), null, { timeout: 10000 });
  console.log('phone shows board when moving:', await P2.p.evaluate(() => !!document.querySelector('.game.moving')));
  await TV.p.waitForTimeout(300);
  await TV.p.screenshot({ path: out + '/tv-game.png' });
  await P2.p.screenshot({ path: out + '/phone-move.png' });
  await P1.p.screenshot({ path: out + '/phone-idle.png' });
  console.log('errors', errs);
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
