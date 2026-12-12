const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const pages = [];
  for (const id of ['hostdev1', 'newdev22']) {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('err', e.message));
    await p.goto('http://localhost:5173/');
    await p.evaluate(async (id) => {
      const { Mesh } = await import('/src/net/mesh.ts');
      const sdp = await import('/src/net/sdp.ts');
      window.sdp = sdp;
      window.mesh = new Mesh(id, []);
      window.ups = [];
      window.mesh.onPeer((pid, up) => window.ups.push([pid, up]));
      window.mesh.onMessage((f, m) => (window.got = m));
    }, id);
    pages.push(p);
  }
  const [H, N] = pages;
  const offer = await H.evaluate(async () => sdp.compress(await mesh.manualOffer()));
  console.log('offer QR payload chars:', offer.length, offer);
  const answer = await N.evaluate(async (o) => sdp.compress(await mesh.manualAnswer('hostdev1', sdp.expand(o))), offer);
  console.log('answer chars:', answer.length);
  await H.evaluate(async (a) => mesh.manualAccept('newdev22', sdp.expand(a)), answer);
  await H.waitForFunction(() => ups.some(([p, u]) => p === 'newdev22' && u), null, { timeout: 10000 });
  await N.evaluate(() => mesh.send('hostdev1', { t: 'intent', i: { t: 'start' } }));
  await H.waitForFunction(() => window.got?.t === 'intent', null, { timeout: 5000 });
  console.log('linked + message delivered');
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
