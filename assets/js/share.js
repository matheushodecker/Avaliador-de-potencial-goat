// Gera a imagem 1080×1920 (formato stories) com o relatório.

import { METRICS } from './analyzer.js';

const C = {
  bg: '#0a0b0c', surface: '#141618', border: '#25292d', text: '#f2f4f5', muted: '#8d949a',
  faint: '#5d646a', green: '#3dd68c', amber: '#f2b632', red: '#ef5350', track: '#262a2e',
};

export const colorFor = (v) => (v >= 80 ? 'green' : v >= 60 ? 'amber' : 'red');

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function card(g, x, y, w, h, r = 36) {
  rr(g, x, y, w, h, r);
  g.fillStyle = C.surface;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = C.border;
  g.stroke();
}

function goat(g, x, y, s, color) {
  // Mesma marca do ícone (viewBox 64).
  const p = new Path2D('M32 54c-4.6-3.7-7.6-8.6-8.6-14.4C18.5 38 14 33.3 12 26.6c-1.4-4.8-1-10.1 1.3-15.6 1.1 5.6 3.6 9.9 7.5 12.8 2.7 2 6 3.4 9.7 4l1.5.2 1.5-.2c3.7-.6 7-2 9.7-4 3.9-2.9 6.4-7.2 7.5-12.8 2.3 5.5 2.7 10.8 1.3 15.6-2 6.7-6.5 11.4-11.4 13-1 5.8-4 10.7-8.6 14.4Z');
  g.save();
  g.translate(x, y);
  g.scale(s / 64, s / 64);
  g.fillStyle = color;
  g.fill(p);
  g.restore();
}

async function loadImg(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

export async function renderShareImage(result) {
  await document.fonts?.ready;
  const W = 1080, H = 1920;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const F = (w, s) => `${w} ${s}px Inter, system-ui, -apple-system, sans-serif`;

  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, 260, 40, W / 2, 260, 900);
  glow.addColorStop(0, 'rgba(61,214,140,0.20)');
  glow.addColorStop(1, 'rgba(61,214,140,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  const M = 72; // margem
  // Avatar
  const av = 260;
  const ax = (W - av) / 2, ay = 120;
  if (result.avatar) {
    const img = await loadImg(result.avatar);
    g.save();
    rr(g, ax, ay, av, av, 64);
    g.clip();
    g.drawImage(img, ax, ay, av, av);
    g.restore();
  }
  rr(g, ax, ay, av, av, 64);
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(61,214,140,0.7)';
  g.stroke();

  // Título
  goat(g, M, 440, 44, C.green);
  g.fillStyle = C.text;
  g.font = F(800, 64);
  g.textBaseline = 'alphabetic';
  g.fillText('Relatório Facial', M, 548);
  g.fillStyle = C.muted;
  g.font = F(500, 34);
  g.fillText(`Formato ${result.shape.toLowerCase()}`, M, 598);

  // Cards grandes
  const gap = 28;
  const bw = (W - 2 * M - gap) / 2, bh = 250, by = 650;
  card(g, M, by, bw, bh);
  card(g, M + bw + gap, by, bw, bh);
  g.font = F(700, 28);
  g.fillStyle = C.muted;
  g.fillText('ATRATIVIDADE', M + 36, by + 64);
  g.fillText('POTENCIAL', M + bw + gap + 36, by + 64);
  g.font = F(800, 124);
  g.fillStyle = C.text;
  g.fillText(String(result.attractiveness), M + 32, by + 190);
  g.fillStyle = C.green;
  g.fillText(String(result.potential), M + bw + gap + 32, by + 190);
  g.font = F(600, 26);
  g.fillStyle = C.muted;
  g.fillText(`${result.tier.name} · top ${result.percentile}%`, M + 36, by + 232);
  g.fillText(`+${result.potential - result.attractiveness} com o plano`, M + bw + gap + 36, by + 232);

  // Análise técnica
  g.font = F(700, 36);
  g.fillStyle = C.text;
  g.fillText('Análise Técnica', M, 990);
  const keys = ['maxilar', result.sex === 'm' ? 'masculinidade' : 'feminilidade', 'pele', 'macas', 'olhos', 'cabelo'];
  const cw = bw, ch = 190, cy0 = 1030;
  keys.forEach((k, i) => {
    const x = M + (i % 2) * (cw + gap);
    const y = cy0 + Math.floor(i / 2) * (ch + 24);
    const v = result.scores[k];
    const col = C[colorFor(v)];
    card(g, x, y, cw, ch, 30);
    g.font = F(700, 25);
    g.fillStyle = C.muted;
    g.fillText(METRICS[k].toUpperCase(), x + 30, y + 52);
    g.font = F(800, 70);
    g.fillStyle = col;
    g.fillText(String(v), x + 28, y + 126);
    const nw = g.measureText(String(v)).width;
    g.font = F(500, 28);
    g.fillStyle = C.faint;
    g.fillText('/100', x + 36 + nw, y + 126);
    rr(g, x + 30, y + 150, cw - 60, 12, 6);
    g.fillStyle = C.track;
    g.fill();
    rr(g, x + 30, y + 150, Math.max(12, (cw - 60) * v / 100), 12, 6);
    g.fillStyle = col;
    g.fill();
  });

  // Rodapé
  const fy = 1760;
  goat(g, W / 2 - 150, fy - 40, 52, C.green);
  g.font = F(800, 40);
  g.fillStyle = C.text;
  g.fillText('GOAT', W / 2 - 88, fy);
  g.font = F(500, 30);
  g.fillStyle = C.muted;
  g.fillText('Avaliador de Potencial', W / 2 - 88, fy + 44);

  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  return { blob, url: URL.createObjectURL(blob) };
}
