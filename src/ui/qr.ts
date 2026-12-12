import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import { h } from './dom';

export function qrEl(text: string, label?: string) {
  const qr = qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const box = h('div', { class: 'qr', role: 'img', 'aria-label': label ?? 'QR' });
  box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  return box;
}

/** Camera view that resolves with the first QR text accepted by `accept`. */
export function scanner(accept: (text: string) => boolean, onDone: (text: string) => void) {
  const video = h('video', { playsinline: true, muted: true, class: 'scanner' });
  const note = h('p', { class: 'muted' });
  const wrap = h('div', { class: 'scan-wrap' }, video, note);
  let stream: MediaStream | undefined;
  let stopped = false;
  const canvas = document.createElement('canvas');
  const stop = () => {
    stopped = true;
    stream?.getTracks().forEach((t) => t.stop());
  };
  navigator.mediaDevices
    ?.getUserMedia({ video: { facingMode: 'environment' } })
    .then((s) => {
      stream = s;
      if (stopped) return stop();
      video.srcObject = s;
      void video.play();
      const loop = () => {
        if (stopped) return;
        if (video.paused && video.isConnected) void video.play(); // re-rendered screens move the element
        if (video.videoWidth) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const c = canvas.getContext('2d', { willReadFrequently: true })!;
          c.drawImage(video, 0, 0);
          const res = jsQR(c.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
          if (res && accept(res.data)) {
            stop();
            return onDone(res.data);
          }
        }
        setTimeout(loop, 200);
      };
      loop();
    })
    .catch((e) => (note.textContent = String(e?.message ?? e)));
  return { el: wrap, stop };
}
