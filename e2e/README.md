Browser checks (headless Chromium, real WebRTC).

- `online.cjs`: needs `npm run signal` and `npx vite preview --port 4173`. Three players join by link, deal, roll, host drops, next takes over.
- `qr-pairing.cjs`, `offline-mesh.cjs`: need `npx vite --port 5173`. QR-sized offer/answer pairing, and a third device linking through the mesh.

Run: `node e2e/<file>`.
