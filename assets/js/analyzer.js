// Transforma os 478 pontos do rosto + máscara de cabelo + pixels da pele em notas de 0 a 100.
// Tudo é determinístico: a mesma foto sempre gera o mesmo resultado.

import { I, FACE_OVAL, MIDLINE, PAIRS, REGIONS } from './landmarks.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
/** 100 no valor ideal, cai suavemente conforme se afasta (tol = desvio onde a nota cai ~40%). */
const bell = (v, ideal, tol) => 100 * Math.exp(-0.5 * ((v - ideal) / tol) ** 2);
/** 0 em `lo`, 100 em `hi` (funciona invertido se lo > hi). */
const ramp = (v, lo, hi) => clamp((v - lo) / (hi - lo), 0, 1) * 100;
const deg = (r) => (r * 180) / Math.PI;
const median = (arr) => {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (arr) => arr.reduce((a, b) => a + b, 0) / (arr.length || 1);
/** Converte uma nota "crua" (0–100) para a escala exibida, que vai de `lo` a `hi`. */
const scale = (raw, lo = 30, hi = 98) => Math.round(clamp(lerp(lo, hi, clamp(raw, 0, 100) / 100), 1, 99));

export const METRICS = {
  maxilar: 'Maxilar',
  masculinidade: 'Masculinidade',
  feminilidade: 'Feminilidade',
  pele: 'Pele',
  macas: 'Maçãs do rosto',
  olhos: 'Olhos',
  cabelo: 'Cabelo',
  simetria: 'Simetria',
  harmonia: 'Harmonia',
};

const WEIGHTS = {
  m: { maxilar: 0.2, macas: 0.12, olhos: 0.17, masculinidade: 0.13, pele: 0.15, cabelo: 0.11, simetria: 0.07, harmonia: 0.05 },
  f: { maxilar: 0.12, macas: 0.14, olhos: 0.2, feminilidade: 0.13, pele: 0.18, cabelo: 0.11, simetria: 0.07, harmonia: 0.05 },
};

// Quanto de cada característica dá para melhorar com hábitos (0 = nada, 1 = tudo).
const IMPROVABLE = {
  pele: 0.8, cabelo: 0.7, maxilar: 0.55, macas: 0.55, olhos: 0.4,
  masculinidade: 0.45, feminilidade: 0.45, simetria: 0.1, harmonia: 0.12,
};

export function analyze({ canvas, landmarks, hairMask, sex = 'm' }) {
  const W = canvas.width;
  const H = canvas.height;
  const P = landmarks.map((p) => ({ x: p.x * W, y: p.y * H }));

  // ---- Frontaliza o rosto em 3D (corrige rosto levemente virado e inclinado) ----
  const P3 = landmarks.map((p) => ({ x: p.x * W, y: p.y * H, z: (p.z || 0) * W }));
  const c3 = P3[168];
  const v = { x: 0, y: 0, z: 0 };
  for (const [r, l] of [[234, 454], [33, 263], [172, 397], [127, 356], [93, 323], [133, 362]]) {
    v.x += P3[l].x - P3[r].x; v.y += P3[l].y - P3[r].y; v.z += P3[l].z - P3[r].z;
  }
  const yawRad = Math.atan2(v.z, v.x);
  const cy = Math.cos(yawRad), sy = Math.sin(yawRad);
  const vy = { x: v.x * cy + v.z * sy, y: v.y };
  const rollRad = Math.atan2(vy.y, vy.x);
  const cr = Math.cos(-rollRad), sr = Math.sin(-rollRad);
  const Q = P3.map((p) => {
    const dx = p.x - c3.x, dy = p.y - c3.y, dz = p.z - c3.z;
    const x1 = dx * cy + dz * sy; // gira no eixo Y (yaw)
    return { x: c3.x + x1 * cr - dy * sr, y: c3.y + x1 * sr + dy * cr };
  });

  // Para amostrar a máscara de cabelo usamos só a correção de inclinação (2D).
  const ir = P[I.irisR];
  const il = P[I.irisL];
  const roll = Math.atan2(il.y - ir.y, il.x - ir.x);
  const c = { x: (ir.x + il.x) / 2, y: (ir.y + il.y) / 2 };
  const rot = (p, a) => {
    const cs = Math.cos(a), sn = Math.sin(a);
    const dx = p.x - c.x, dy = p.y - c.y;
    return { x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs };
  };
  const Q2 = P.map((p) => rot(p, -roll));
  const toImg = (p) => rot(p, roll);
  const d = (a, b) => Math.hypot(Q[a].x - Q[b].x, Q[a].y - Q[b].y);

  // ---- Medidas básicas ----
  const fw = Q[I.cheekL].x - Q[I.cheekR].x; // largura bizigomática
  const browY = (Q[I.browLowR].y + Q[I.browLowL].y + Q[65].y + Q[295].y) / 4; // linha das sobrancelhas
  const pupilY = (Q[I.irisR].y + Q[I.irisL].y) / 2;
  const stomionY = (Q[I.lipInUp].y + Q[I.lipInLow].y) / 2;
  const chinY = Q[I.chin].y;

  const warnings = [];
  const yaw = deg(yawRad);
  if (fw < 160) warnings.push('small');
  if (Math.abs(yaw) > 12) warnings.push('turned');
  if (Math.abs(yaw) > 24) warnings.push('profile');
  if (Math.abs(deg(roll)) > 15) warnings.push('tilted');

  // ---- Cabelo (máscara de segmentação, no referencial 2D) ----
  const fw2 = Q2[I.cheekL].x - Q2[I.cheekR].x;
  const browY2 = (Q2[I.browLowR].y + Q2[I.browLowL].y + Q2[65].y + Q2[295].y) / 4;
  const hair = hairInfo({ Q: Q2, toImg, fw: fw2, browY: browY2, hairMask, W, H });

  // ---- Terços faciais ----
  const midThird = Q[I.subnasale].y - browY;
  const lowThird = chinY - Q[I.subnasale].y;
  const hasHairline = hair && hair.hairlineDist != null && !hair.fringe;
  const upThird = hasHairline ? hair.hairlineDist * fw : null;
  const topY = hasHairline ? browY - upThird : Q[I.top].y - 0.12 * fw;
  const faceLen = chinY - topY;

  // ---- Larguras ----
  const jawW = Q[I.jawL].x - Q[I.jawR].x;
  const midW = Q[I.midL].x - Q[I.midR].x;
  const foreW = Q[I.foreL].x - Q[I.foreR].x;
  const chinW = Q[I.chinL].x - Q[I.chinR].x;
  const lowJawW = Q[I.jawLowL].x - Q[I.jawLowR].x;

  // ---- Olhos ----
  const eyeWR = d(I.eyeOutR, I.eyeInR);
  const eyeWL = d(I.eyeOutL, I.eyeInL);
  const eyeW = (eyeWR + eyeWL) / 2;
  const eyeH = (d(I.lidUpR, I.lidLowR) + d(I.lidUpL, I.lidLowL)) / 2;
  const tiltR = deg(Math.atan2(Q[I.eyeInR].y - Q[I.eyeOutR].y, Q[I.eyeInR].x - Q[I.eyeOutR].x));
  const tiltL = deg(Math.atan2(Q[I.eyeInL].y - Q[I.eyeOutL].y, Q[I.eyeOutL].x - Q[I.eyeInL].x));
  const ipd = Q[I.irisL].x - Q[I.irisR].x;
  const intercanthal = Q[I.eyeInL].x - Q[I.eyeInR].x;
  const browEye = ((Q[I.lidUpR].y - Q[I.browLowR].y) + (Q[I.lidUpL].y - Q[I.browLowL].y)) / 2 / eyeW;

  // ---- Ângulo da mandíbula (quanto mais "quina", mais definido) ----
  const angleAt = (a, b, cIdx) => {
    const v1 = { x: Q[a].x - Q[b].x, y: Q[a].y - Q[b].y };
    const v2 = { x: Q[cIdx].x - Q[b].x, y: Q[cIdx].y - Q[b].y };
    const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
    return deg(Math.acos(clamp(cos, -1, 1)));
  };
  const gonialAngle = (angleAt(I.upJawR, I.jawR, I.lowJawR) + angleAt(I.upJawL, I.jawL, I.lowJawL)) / 2;
  const chinAngle = angleAt(I.jawR, I.chin, I.jawL);

  // ---- Simetria ----
  const symmetry = symmetryInfo(Q, fw);

  // ---- Pele ----
  const skin = skinInfo({ canvas, P, fwPx: fw2, hairAt: hair?.atImg });

  const raw = {
    fw,
    fwhr: fw / (Q[I.upperLip].y - browY),
    jawRatio: jawW / fw,
    midRatio: midW / fw,
    foreRatio: foreW / fw,
    chinRatio: chinW / jawW,
    lowJawRatio: lowJawW / fw,
    faceRatio: faceLen / fw,
    gonialAngle,
    chinAngle,
    chinHeight: (chinY - stomionY) / (stomionY - Q[I.subnasale].y),
    midface: ipd / (Q[I.upperLip].y - pupilY),
    esr: ipd / fw,
    canthalTilt: (tiltR + tiltL) / 2,
    eyeAspect: eyeH / eyeW,
    eyeAsym: Math.abs(eyeWR - eyeWL) / eyeW,
    browEye,
    noseRatio: (Q[I.alaL].x - Q[I.alaR].x) / intercanthal,
    mouthRatio: d(I.mouthR, I.mouthL) / ipd,
    lipFullness: (Q[I.lowerLip].y - Q[I.upperLip].y) / d(I.mouthR, I.mouthL),
    thirds: upThird != null ? [upThird, midThird, lowThird].map((v) => v / (upThird + midThird + lowThird)) : null,
    lowMid: lowThird / midThird,
    asym: symmetry,
    yaw,
    roll: deg(roll),
    pitch: (Q[I.noseTip].y - pupilY) / (chinY - pupilY),
    hair,
    skin,
  };

  if (raw.eyeAspect < 0.17) warnings.push('eyesClosed');
  if (hair && hair.outside > 6) warnings.push('cropped');

  const scores = scoreAll(raw, sex);
  const w = WEIGHTS[sex];
  const attractiveness = Math.round(Object.entries(w).reduce((acc, [k, wt]) => acc + scores[k] * wt, 0));
  const potential = Math.max(
    attractiveness + 3,
    Math.round(Object.entries(w).reduce((acc, [k, wt]) => {
      const s = scores[k];
      return acc + (s + IMPROVABLE[k] * Math.max(0, 97 - s)) * wt;
    }, 0)),
  );

  return {
    sex,
    shape: faceShape(raw),
    scores,
    attractiveness,
    potential: Math.min(99, potential),
    percentile: topPercent(attractiveness),
    tier: tierOf(attractiveness),
    plan: buildPlan(scores, raw, sex),
    tips: Object.fromEntries(Object.keys(TIPS).map((k) => [k, pickTips(k, raw)])),
    details: buildDetails(scores, raw, sex),
    warnings,
    raw,
  };
}

// ======================================================================
// Cabelo
// ======================================================================
function hairInfo({ Q, toImg, fw, browY, hairMask, W, H }) {
  if (!hairMask) return null;
  const { data, width: mw, height: mh } = hairMask;
  const sx = mw / W, sy = mh / H;
  /** 1 = cabelo, 0 = não, -1 = fora da imagem */
  const at = (x, y) => {
    const p = toImg({ x, y });
    const ix = Math.round(p.x * sx), iy = Math.round(p.y * sy);
    if (ix < 0 || iy < 0 || ix >= mw || iy >= mh) return -1;
    return data[iy * mw + ix] ? 1 : 0;
  };
  const atImg = (x, y) => {
    const ix = Math.round(x * sx), iy = Math.round(y * sy);
    if (ix < 0 || iy < 0 || ix >= mw || iy >= mh) return 0;
    return data[iy * mw + ix] ? 1 : 0;
  };

  // Linha do cabelo: sobe de cada coluna da testa até achar cabelo.
  const x0 = Q[I.foreInR].x, x1 = Q[I.foreInL].x;
  const cols = 24;
  const found = [];
  let outside = 0;
  for (let k = 0; k <= cols; k++) {
    const x = lerp(x0, x1, k / cols);
    let hit = null;
    for (let t = 0.02; t <= 1.1; t += 0.01) {
      const v = at(x, browY - t * fw);
      if (v === -1) { outside++; break; }
      if (v === 1) {
        // exige 3 amostras seguidas para ignorar fios soltos
        if (at(x, browY - (t + 0.01) * fw) === 1 && at(x, browY - (t + 0.02) * fw) === 1) { hit = t; break; }
      }
    }
    if (hit != null) found.push(hit);
  }
  const hairlineFound = found.length >= (cols + 1) * 0.45;
  const hairlineDist = hairlineFound ? median(found) : null;
  const fringe = hairlineFound && hairlineDist < 0.16;

  // Cobertura no topo da cabeça.
  let topHair = 0, topTotal = 0;
  const tx0 = Q[I.foreTopR].x, tx1 = Q[I.foreTopL].x;
  const ty = Q[I.top].y;
  for (let gy = 0; gy <= 10; gy++) {
    for (let gx = 0; gx <= 14; gx++) {
      const v = at(lerp(tx0, tx1, gx / 14), ty - lerp(0.12, 0.42, gy / 10) * fw);
      if (v === -1) continue;
      topTotal++;
      topHair += v;
    }
  }
  const coverage = topTotal > 20 ? topHair / topTotal : null;

  // Volume: área total de cabelo ao redor do rosto (em unidades de largura do rosto²).
  let vol = 0;
  const step = fw / 40;
  const vx0 = Q[I.cheekR].x - 0.45 * fw, vx1 = Q[I.cheekL].x + 0.45 * fw;
  const vy0 = Q[I.top].y - 0.9 * fw, vy1 = Q[I.chin].y;
  for (let y = vy0; y <= vy1; y += step) {
    for (let x = vx0; x <= vx1; x += step) {
      if (at(x, y) === 1) vol++;
    }
  }
  const volume = (vol * step * step) / (fw * fw);

  return { hairlineDist, hairlineFound, fringe, coverage, volume, outside, atImg };
}

// ======================================================================
// Simetria: espelha os pontos do lado direito sobre a linha média.
// ======================================================================
function symmetryInfo(Q, fw) {
  // Ajusta x = a*y + b pelos pontos da linha média.
  const pts = MIDLINE.map((i) => Q[i]);
  const my = mean(pts.map((p) => p.y));
  const mx = mean(pts.map((p) => p.x));
  let num = 0, den = 0;
  for (const p of pts) { num += (p.y - my) * (p.x - mx); den += (p.y - my) ** 2; }
  const a = den ? num / den : 0;
  const b = mx - a * my;
  // Reflexão sobre a reta x - a*y - b = 0
  const n = Math.hypot(1, a);
  const ux = 1 / n, uy = -a / n;
  const errs = PAIRS.map(([r, l]) => {
    const p = Q[r];
    const dist = (p.x - a * p.y - b) / n;
    const m = { x: p.x - 2 * dist * ux, y: p.y - 2 * dist * uy };
    return Math.hypot(m.x - Q[l].x, m.y - Q[l].y) / fw;
  });
  return mean(errs);
}

// ======================================================================
// Pele: textura (poros/acne), manchas, uniformidade do tom, brilho e olheiras.
// ======================================================================
function skinInfo({ canvas, P, fwPx, hairAt }) {
  const s = Math.min(1, 260 / fwPx);
  const xs = FACE_OVAL.map((i) => P[i].x), ys = FACE_OVAL.map((i) => P[i].y);
  const bx0 = Math.max(0, Math.floor(Math.min(...xs)));
  const by0 = Math.max(0, Math.floor(Math.min(...ys)));
  const bx1 = Math.min(canvas.width, Math.ceil(Math.max(...xs)));
  const by1 = Math.min(canvas.height, Math.ceil(Math.max(...ys)));
  const bw = Math.max(8, Math.round((bx1 - bx0) * s));
  const bh = Math.max(8, Math.round((by1 - by0) * s));

  const cv = document.createElement('canvas');
  cv.width = bw; cv.height = bh;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, bx0, by0, bx1 - bx0, by1 - by0, 0, 0, bw, bh);
  const px = g.getImageData(0, 0, bw, bh).data;

  // Máscara das regiões (desenha polígonos com cores-código).
  const mk = document.createElement('canvas');
  mk.width = bw; mk.height = bh;
  const mg = mk.getContext('2d', { willReadFrequently: true });
  const local = (i) => [(P[i].x - bx0) * s, (P[i].y - by0) * s];
  const fill = (poly, code) => {
    mg.fillStyle = `rgb(${code},0,0)`;
    mg.beginPath();
    poly.forEach((i, k) => { const [x, y] = local(i); k ? mg.lineTo(x, y) : mg.moveTo(x, y); });
    mg.closePath();
    mg.fill();
  };
  fill(REGIONS.forehead, 40);
  fill(REGIONS.cheekR, 80);
  fill(REGIONS.cheekL, 80);
  fill(REGIONS.underEyeR, 120);
  fill(REGIONS.underEyeL, 120);
  const mdata = mg.getImageData(0, 0, bw, bh).data;

  // RGB -> Lab
  const N = bw * bh;
  const Lc = new Float32Array(N), Ac = new Float32Array(N), Bc = new Float32Array(N);
  const lin = (u) => { u /= 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; };
  const LUT = new Float32Array(256);
  for (let i = 0; i < 256; i++) LUT[i] = lin(i);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  for (let i = 0; i < N; i++) {
    const r = LUT[px[i * 4]], gg = LUT[px[i * 4 + 1]], b = LUT[px[i * 4 + 2]];
    const X = (0.4124 * r + 0.3576 * gg + 0.1805 * b) / 0.95047;
    const Y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    const Z = (0.0193 * r + 0.1192 * gg + 0.9505 * b) / 1.08883;
    const fx = f(X), fy = f(Y), fz = f(Z);
    Lc[i] = 116 * fy - 16;
    Ac[i] = 500 * (fx - fy);
    Bc[i] = 200 * (fy - fz);
  }

  const blurL1 = boxBlur(Lc, bw, bh, 1);
  const blurL4 = boxBlur(Lc, bw, bh, 4);
  const blurL9 = boxBlur(Lc, bw, bh, 7);
  const blurA9 = boxBlur(Ac, bw, bh, 7);

  // Classifica pixels por região (ignora bordas anti-aliased e cabelo).
  const cheekIdx = [], foreIdx = [], underIdx = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = y * bw + x;
      const code = mdata[i * 4];
      if (code !== 40 && code !== 80 && code !== 120) continue;
      if (code === 40 && hairAt && hairAt(bx0 + x / s, by0 + y / s)) continue;
      (code === 80 ? cheekIdx : code === 40 ? foreIdx : underIdx).push(i);
    }
  }
  if (cheekIdx.length < 80) return null;

  const cheekL = median(cheekIdx.map((i) => Lc[i]));
  // Remove da testa o que for muito escuro (fios, sobrancelha, sombra).
  const fore = foreIdx.filter((i) => Lc[i] > cheekL - 22 && Lc[i] < cheekL + 25);
  const useFore = fore.length > cheekIdx.length * 0.25;
  const skinIdx = useFore ? cheekIdx.concat(fore) : cheekIdx;

  const stats = (idx) => {
    let tex = 0, spots = 0, shine = 0, n = 0;
    for (const i of idx) {
      // Bordas muito fortes (fios de cabelo, armação de óculos, texto) não são pele.
      if (Math.abs(Lc[i] - blurL4[i]) > 18) continue;
      n++;
      tex += Math.min(8, Math.abs(blurL1[i] - blurL4[i]));
      if (Ac[i] - blurA9[i] > 4.5 || blurL9[i] - Lc[i] > 6) spots++;
      if (Lc[i] > 88 && Math.hypot(Ac[i], Bc[i]) < 12) shine++;
    }
    n = n || 1;
    return { tex: tex / n, spots: spots / n, shine: shine / n };
  };
  const cheekSt = stats(cheekIdx);
  const foreSt = useFore ? stats(fore) : cheekSt;
  // Bochechas pesam mais: são a área mais confiável (sem cabelo, sem sombra de sobrancelha).
  // Se a testa destoa demais das bochechas, provavelmente há franja/sombra: confia menos nela.
  const wf = foreSt.tex > cheekSt.tex * 2.5 + 0.2 ? 0.1 : 0.35;
  const mix = (k) => (1 - wf) * cheekSt[k] + wf * foreSt[k];
  const tex = mix('tex'), spots = mix('spots'), shine = mix('shine');
  const cheekOnly = cheekSt;

  const aVals = skinIdx.map((i) => blurA9[i]);
  const aMean = mean(aVals);
  const tone = Math.sqrt(mean(aVals.map((v) => (v - aMean) ** 2)));
  const redness = aMean;

  const underL = underIdx.length > 20 ? median(underIdx.map((i) => Lc[i])) : cheekL;
  const darkCircles = cheekL - underL;

  return { texture: tex, spots, tone, shine, redness, darkCircles, lightness: cheekL, usedForehead: useFore, scale: s, cheekTex: cheekOnly.tex, cheekSpots: cheekOnly.spots };
}

function boxBlur(src, w, h, r) {
  // Blur em caixa com imagem integral (rápido e suficiente para separar textura fina).
  const out = new Float32Array(w * h);
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x];
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
      out[y * w + x] = sum / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

// ======================================================================
// Notas
// ======================================================================
function scoreAll(r, sex) {
  const m = sex === 'm';
  const s = {};

  // Maxilar: largura da mandíbula vs maçãs, definição do ângulo e proporção do queixo.
  const jawWidth = m ? bell(r.jawRatio, 0.84, 0.08) : bell(r.jawRatio, 0.77, 0.07);
  const jawDef = ramp(r.gonialAngle, 166, 142);
  const chin = bell(r.chinHeight, m ? 1.75 : 1.6, 0.3);
  s.maxilar = scale(0.45 * jawWidth + 0.35 * jawDef + 0.2 * chin);

  // Maçãs do rosto: quanto o rosto afina abaixo do zigomático + compacidade do terço médio.
  const taper = ramp(r.midRatio, 0.96, 0.84);
  const midface = bell(r.midface, 1.0, 0.12);
  s.macas = scale(0.6 * taper + 0.4 * midface);

  // Olhos: inclinação cantal, espaçamento, formato, olheiras e simetria.
  const tilt = ramp(r.canthalTilt, -3, 9);
  const spacing = bell(r.esr, 0.46, 0.035);
  const shape = m ? bell(r.eyeAspect, 0.3, 0.08) : bell(r.eyeAspect, 0.36, 0.08);
  const circles = r.skin ? ramp(r.skin.darkCircles, 18, 5) : 70;
  const eyeSym = ramp(r.eyeAsym, 0.14, 0.02);
  s.olhos = scale(0.32 * tilt + 0.22 * spacing + 0.18 * shape + 0.16 * circles + 0.12 * eyeSym);

  // Dimorfismo sexual.
  if (m) {
    const fwhr = ramp(r.fwhr, 1.45, 1.95);
    const jaw = ramp(r.jawRatio, 0.72, 0.88);
    const brow = ramp(r.browEye, 0.75, 0.35);
    const lower = ramp(r.lowMid, 0.8, 1.15);
    s.masculinidade = scale(0.32 * fwhr + 0.28 * jaw + 0.25 * brow + 0.15 * lower);
  } else {
    const eyes = ramp(r.eyeAspect, 0.26, 0.42);
    const brow = ramp(r.browEye, 0.35, 0.75);
    const jaw = ramp(r.jawRatio, 0.88, 0.72);
    const lips = ramp(r.lipFullness, 0.3, 0.55);
    s.feminilidade = scale(0.25 * eyes + 0.25 * brow + 0.25 * jaw + 0.25 * lips);
  }

  // Pele: espinhas/manchas e textura pesam mais (média geométrica).
  if (r.skin) {
    const tex = Math.max(5, ramp(r.skin.texture, 0.8, 0.25)) / 100;
    const spots = Math.max(5, ramp(r.skin.spots, 0.045, 0.002)) / 100;
    const tone = Math.max(10, ramp(r.skin.tone, 4.2, 1.2)) / 100;
    const shine = Math.max(10, ramp(r.skin.shine, 0.14, 0.01)) / 100;
    const raw = 100 * tex ** 0.6 * spots ** 0.6 * tone ** 0.15 * shine ** 0.1;
    s.pele = scale(raw, 15, 97);
  } else {
    s.pele = 60;
  }

  // Cabelo.
  const h = r.hair;
  if (h) {
    const cov = h.coverage == null ? 70 : ramp(h.coverage, 0.35, 0.88);
    const vol = ramp(h.volume, 0.12, 0.5);
    let line;
    if (h.fringe) line = 75;
    else if (h.hairlineDist == null) line = h.coverage != null && h.coverage < 0.4 ? 15 : 55;
    else line = bell(h.hairlineDist, 0.45, 0.14);
    s.cabelo = scale(0.45 * cov + 0.25 * vol + 0.3 * line, 25, 98);
  } else {
    s.cabelo = 65;
  }

  // Simetria e harmonia das proporções.
  s.simetria = scale(ramp(r.asym, 0.06, 0.012), 35, 98);
  const harm = [
    bell(r.noseRatio, 1.0, 0.15),
    bell(r.mouthRatio, 0.83, 0.12),
    bell(r.lowMid, 1.0, 0.15),
  ];
  if (r.thirds) harm.push(bell(Math.max(...r.thirds) - Math.min(...r.thirds), 0.03, 0.08));
  s.harmonia = scale(mean(harm), 35, 98);

  return s;
}

// ======================================================================
// Formato do rosto
// ======================================================================
function faceShape(r) {
  const len = r.faceRatio;
  const jaw = r.jawRatio;
  const fore = r.foreRatio;
  const angular = r.gonialAngle < 152;
  if (fore - jaw > 0.12) return 'Coração';
  if (fore < 0.83 && jaw < 0.8) return 'Diamante';
  if (jaw - fore > 0.04) return 'Triangular';
  if (len > 1.5) return angular ? 'Retangular' : 'Oblongo';
  if (len < 1.36) return angular ? 'Quadrado' : 'Redondo';
  return angular && jaw > 0.84 ? 'Quadrado' : 'Oval';
}

// ======================================================================
// Tier, percentil, detalhes e plano
// ======================================================================
export function tierOf(score) {
  if (score >= 88) return { name: 'GOAT', tone: 'goat' };
  if (score >= 80) return { name: 'Muito atraente', tone: 'high' };
  if (score >= 72) return { name: 'Atraente', tone: 'high' };
  if (score >= 64) return { name: 'Acima da média', tone: 'mid' };
  if (score >= 55) return { name: 'Na média', tone: 'mid' };
  return { name: 'Em construção', tone: 'low' };
}

function topPercent(score) {
  // Distribuição aproximada: média 62, desvio 12.
  const z = (score - 62) / 12;
  const cdf = 0.5 * (1 + erf(z / Math.SQRT2));
  return clamp(Math.round((1 - cdf) * 100), 1, 99);
}

function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

const fmt = (v, n = 2) => v.toFixed(n).replace('.', ',');
const sign = (v, n = 1) => (v >= 0 ? '+' : '−') + fmt(Math.abs(v), n);

function buildDetails(s, r, sex) {
  const m = sex === 'm';
  const D = {};
  D.maxilar = [
    ['Largura da mandíbula', `${Math.round(r.jawRatio * 100)}% das maçãs`, `ideal ${m ? '84–90' : '74–82'}%`],
    ['Definição do ângulo', `${Math.round(r.gonialAngle)}°`, 'quanto menor, mais marcado'],
    ['Queixo / lábio superior', `${fmt(r.chinHeight, 1)}×`, `ideal ~${m ? '2,1' : '1,9'}×`],
  ];
  D.macas = [
    ['Afinamento abaixo das maçãs', `${Math.round((1 - r.midRatio) * 100)}%`, 'quanto maior, mais esculpido'],
    ['Terço médio (pupilas ÷ boca)', `${fmt(r.midface)}`, 'ideal ~1,0 (compacto)'],
  ];
  D.olhos = [
    ['Inclinação cantal', `${sign(r.canthalTilt)}°`, 'positivo = canto externo mais alto'],
    ['Distância entre pupilas', `${Math.round(r.esr * 100)}% do rosto`, 'ideal ~46%'],
    ['Abertura', `${fmt(r.eyeAspect)}`, m ? 'amendoado ~0,30' : 'ideal ~0,36'],
    ['Olheiras', r.skin ? darkCirclesLabel(r.skin.darkCircles) : '—', ''],
  ];
  const dim = m ? 'masculinidade' : 'feminilidade';
  D[dim] = m
    ? [
      ['Largura ÷ altura do rosto (FWHR)', fmt(r.fwhr), 'acima de 1,9 = mais masculino'],
      ['Sobrancelha → olho', fmt(r.browEye), 'mais baixa = olhar mais intenso'],
      ['Terço inferior ÷ médio', fmt(r.lowMid), '>1 = queixo forte'],
    ]
    : [
      ['Abertura dos olhos', fmt(r.eyeAspect), 'maior = traço mais feminino'],
      ['Sobrancelha → olho', fmt(r.browEye), 'mais alta = mais feminino'],
      ['Volume dos lábios', fmt(r.lipFullness), 'maior = mais feminino'],
      ['Largura da mandíbula', `${Math.round(r.jawRatio * 100)}%`, 'mais fina = mais feminino'],
    ];
  D.pele = r.skin
    ? [
      ['Textura (poros, relevo)', skinLevel(r.skin.texture, 0.35, 0.6), ''],
      ['Manchas / espinhas', `${fmt(r.skin.spots * 100, 1)}% da área`, ''],
      ['Uniformidade do tom', r.skin.tone <= 2.2 ? 'Uniforme' : r.skin.tone <= 3.2 ? 'Leve variação' : 'Irregular', ''],
      ['Oleosidade (brilho)', r.skin.shine > 0.08 ? 'Alta' : r.skin.shine > 0.03 ? 'Moderada' : 'Baixa', ''],
    ]
    : [['Pele', 'Não foi possível medir', '']];
  const h = r.hair;
  D.cabelo = h
    ? [
      ['Cobertura no topo', h.coverage == null ? '—' : `${Math.round(h.coverage * 100)}%`, ''],
      ['Volume', h.volume < 0.18 ? 'Baixo' : h.volume < 0.35 ? 'Médio' : 'Alto', ''],
      ['Linha do cabelo', h.fringe ? 'Coberta (franja)' : h.hairlineDist == null ? 'Não detectada' : hairlineLabel(h.hairlineDist), ''],
    ]
    : [['Cabelo', 'Não foi possível medir', '']];
  D.simetria = [['Desvio médio entre os lados', `${fmt(r.asym * 100, 1)}%`, 'abaixo de 2% é excelente']];
  D.harmonia = [
    ['Nariz ÷ distância entre olhos', fmt(r.noseRatio), 'ideal ~1,0'],
    ['Boca ÷ distância das pupilas', fmt(r.mouthRatio), 'ideal ~0,95'],
    ['Terços faciais', r.thirds ? r.thirds.map((t) => Math.round(t * 100)).join(' / ') : 'testa coberta', 'ideal 33 / 33 / 33'],
  ];
  return D;
}

function skinLevel(v, good, mid) {
  return v <= good ? 'Lisa' : v <= mid ? 'Moderada' : 'Irregular';
}
function darkCirclesLabel(v) {
  return v < 7 ? 'Leves' : v < 13 ? 'Moderadas' : 'Marcadas';
}
function hairlineLabel(t) {
  return t > 0.65 ? 'Alta (entradas)' : t < 0.3 ? 'Baixa' : 'Proporcional';
}

const TIPS = {
  pele: [
    'Limpeza suave de manhã e à noite (sabonete facial, nada de sabonete de corpo).',
    'Protetor solar FPS 30+ todo dia — é o anti-idade mais barato que existe.',
    'Hidratante leve, mesmo com pele oleosa.',
    'Espinhas: ácido salicílico ou peróxido de benzoíla; acne persistente → dermatologista.',
    'Sono, água e menos açúcar/ultraprocessados aparecem na pele em 4–6 semanas.',
  ],
  cabelo: [
    'Corte com laterais mais curtas e volume em cima alonga e estrutura o rosto.',
    'Leve uma foto de referência ao barbeiro e retoque a cada 3–4 semanas.',
    'Use pomada/pó modelador de efeito seco para dar volume.',
    'Entradas ou queda? Dermatologista — tratamentos funcionam melhor no começo.',
  ],
  maxilar: [
    'Reduzir o % de gordura corporal é o que mais revela a mandíbula.',
    'Barba bem desenhada (ou por fazer) marca o contorno do maxilar.',
    'Postura: pescoço alinhado e língua apoiada no céu da boca.',
    'Treino de força + proteína (1,6 g/kg) ajudam a recompor o corpo.',
  ],
  macas: [
    'Menos gordura facial = maçãs mais aparentes: déficit calórico leve e constante.',
    'Reduza sódio e álcool — causam inchaço que esconde a estrutura.',
    'Durma de 7 a 9 h; rosto descansado desincha.',
  ],
  olhos: [
    'Durma de 7 a 9 h com horário fixo — olheiras e inchaço caem rápido.',
    'Compressa fria pela manhã e protetor solar ao redor dos olhos.',
    'Sobrancelhas: só limpe os fios entre elas e abaixo; mantenha o volume.',
  ],
  masculinidade: [
    'Treino de força com foco em ombros, trapézio e pescoço.',
    'Barba (se cresce) aumenta a percepção de maturidade e mandíbula.',
    'Sobrancelhas naturais e cheias; evite afinar demais.',
  ],
  feminilidade: [
    'Sobrancelhas bem desenhadas e levemente arqueadas abrem o olhar.',
    'Hidratação labial diária; batom/gloss com tom próximo ao natural.',
    'Máscara de cílios e curvex realçam o formato dos olhos.',
  ],
};

function buildPlan(s, r, sex) {
  const w = WEIGHTS[sex];
  const keys = Object.keys(TIPS).filter((k) => k in w && IMPROVABLE[k] >= 0.3);
  const items = keys.map((k) => {
    const gain = IMPROVABLE[k] * Math.max(0, 97 - s[k]) * w[k];
    return { key: k, label: METRICS[k], score: s[k], target: Math.round(s[k] + IMPROVABLE[k] * Math.max(0, 97 - s[k])), gain, tips: pickTips(k, r) };
  });
  items.sort((a, b) => b.gain - a.gain);
  return items.slice(0, 4).filter((it) => it.gain > 0.3);
}

function pickTips(k, r) {
  const t = TIPS[k];
  if (k === 'pele' && r.skin) {
    const out = [t[0], t[1]];
    if (r.skin.spots > 0.012 || r.skin.texture > 0.45) out.push(t[3]);
    else out.push(t[2]);
    out.push(t[4]);
    return out;
  }
  if (k === 'cabelo' && r.hair) {
    const out = [];
    if ((r.hair.hairlineDist ?? 0) > 0.65 || (r.hair.coverage ?? 1) < 0.5) out.push(t[3]);
    out.push(t[0], t[2], t[1]);
    return out.slice(0, 3);
  }
  if (k === 'olhos' && r.skin && r.skin.darkCircles < 7) return [t[2], t[1], t[0]];
  return t.slice(0, 3);
}
