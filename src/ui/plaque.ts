/** Room-name plaques, shared by the flat and the 3D board. */
/** The plaque outline: scalloped corners and a rounded tab at each end, like the brass nameplates in the UI. */
function plaquePath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, b: number) {
  const m = y + h / 2;
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.arc(x + w, y, r, Math.PI, Math.PI / 2, true);
  g.lineTo(x + w, m - b);
  g.arc(x + w, m, b, -Math.PI / 2, Math.PI / 2);
  g.lineTo(x + w, y + h - r);
  g.arc(x + w, y + h, r, -Math.PI / 2, -Math.PI, true);
  g.lineTo(x + r, y + h);
  g.arc(x, y + h, r, 0, -Math.PI / 2, true);
  g.lineTo(x, m + b);
  g.arc(x, m, b, Math.PI / 2, (3 * Math.PI) / 2);
  g.lineTo(x, y + r);
  g.arc(x, y, r, Math.PI / 2, 0, true);
  g.closePath();
}

/** A room's name on an indigo plaque with a gold rim, in the heading face: drawn on a canvas of its own, for either board. */
export function plaqueCanvas(text: string, lit = false, red = false) {
  const px = 52;
  const font = `700 ${px}px "Reem Kufi", Cinzel, serif`;
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = font;
  const B = 16; // room for the end tabs and the shadow
  const H = 104;
  const W = Math.ceil(g.measureText(text).width) + 2 * 58;
  c.width = W + 2 * B;
  c.height = H + 2 * B;
  const [x, y] = [B, B - 3];
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.6)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  const fill = g.createLinearGradient(0, y, 0, y + H);
  fill.addColorStop(0, red ? '#e0413a' : lit ? '#ffe7a0' : '#30265a');
  fill.addColorStop(1, red ? '#7d1414' : lit ? '#c4932f' : '#171029');
  g.fillStyle = fill;
  plaquePath(g, x, y, W, H, 18, 12);
  g.fill();
  g.restore();
  const gold = g.createLinearGradient(0, y, 0, y + H);
  gold.addColorStop(0, '#ffe08a');
  gold.addColorStop(0.5, '#d4a63c');
  gold.addColorStop(1, '#8f611c');
  g.strokeStyle = gold;
  g.lineWidth = 5;
  g.stroke();
  plaquePath(g, x + 9, y + 9, W - 18, H - 18, 12, 7);
  g.lineWidth = 1.5;
  g.globalAlpha = 0.75;
  g.stroke();
  g.globalAlpha = 1;
  for (const rx of [x + 20, x + W - 20]) {
    g.fillStyle = gold;
    g.beginPath();
    g.arc(rx, y + H / 2, 4.5, 0, Math.PI * 2);
    g.fill();
  }
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (red) lit = false; // cream letters on red, like the unlit plaque
  g.fillStyle = lit ? 'rgba(255,248,220,0.6)' : 'rgba(0,0,0,0.55)';
  g.fillText(text, c.width / 2, y + H / 2 + 3);
  g.fillStyle = lit ? '#2a1d4a' : '#f6ecd2';
  g.fillText(text, c.width / 2, y + H / 2 + 1);
  return c;
}
