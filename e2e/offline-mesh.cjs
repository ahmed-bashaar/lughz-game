const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ids = ['aaaa1111', 'bbbb2222', 'cccc3333'];
  const pages = [];
  for (const [i, id] of ids.entries()) {
    const p = await (await b.newContext()).newPage();
    p.on('pageerror', (e) => console.log('err', id, e.message));
    await p.goto('http://localhost:5173/');
    await p.evaluate(async ({ id, create }) => {
      const { Mesh } = await import('/src/net/mesh.ts');
      const { Room } = await import('/src/net/room.ts');
      const { keypair } = await import('/src/net/crypto.ts');
      window.sdp = await import('/src/net/sdp.ts');
      const m = new Map();
      const store = { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) };
      window.mesh = new Mesh(id, []);
      window.room = new Room(window.mesh, { id, name: id, role: 'player' }, keypair(), store, create ? { create: 'OFFL1' } : { join: 'OFFL1' });
    }, { id, create: i === 0 });
    pages.push(p);
  }
  const [H, N1, N2] = pages;
  for (const [N, nid] of [[N1, ids[1]], [N2, ids[2]]]) {
    const offer = await H.evaluate(async () => sdp.compress(await mesh.manualOffer()));
    const ans = await N.evaluate(async (o) => sdp.compress(await mesh.manualAnswer('aaaa1111', sdp.expand(o))), offer);
    await H.evaluate(async ({ a, nid }) => mesh.manualAccept(nid, sdp.expand(a)), { a: ans, nid });
    await H.waitForFunction((nid) => mesh.peers().includes(nid), nid, { timeout: 10000 });
  }
  // N1 and N2 were never paired directly: the mesh must link them through H.
  await N1.waitForFunction(() => mesh.peers().includes('cccc3333'), null, { timeout: 15000 });
  console.log('N1 peers', await N1.evaluate(() => mesh.peers()));
  console.log('members', await N2.evaluate(() => room.rs.members.map((m) => m.id)));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
