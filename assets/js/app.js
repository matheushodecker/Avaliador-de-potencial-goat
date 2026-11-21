import { loadVision, detect } from './vision.js';
import { analyze, METRICS } from './analyzer.js';
import { renderShareImage, colorFor } from './share.js';
import * as history from './history.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } },
};

const state = {
  sex: store.get('goat.sex', 'm') === 'f' ? 'f' : 'm',
  stream: null,
  timer: false,
  result: null,
  share: null,
  scanToken: 0,
  pending: null,
};

const WARN_TEXT = {
  small: 'Seu rosto ficou pequeno na foto — aproxime a câmera para mais precisão.',
  turned: 'Rosto levemente virado — algumas medidas podem variar um pouco.',
  profile: 'Rosto bem de lado — as proporções podem estar distorcidas.',
  eyesClosed: 'Olhos fechados ou semicerrados — a nota dos olhos pode estar subestimada.',
  cropped: 'O topo da cabeça ficou cortado — a nota do cabelo pode variar.',
};

// ======================================================================
// Navegação
// ======================================================================
function show(id) {
  $$('.screen').forEach((s) => s.classList.toggle('is-active', s.id === id));
  if (id !== 'camera') stopCamera();
  if (id !== 'scan') state.scanToken++;
  window.scrollTo(0, 0);
}

function go(id, { replace = false } = {}) {
  show(id);
  const url = id === 'home' ? location.pathname + location.search : `#${id}`;
  if (replace) window.history.replaceState({ screen: id }, '', url);
  else window.history.pushState({ screen: id }, '', url);
}

window.addEventListener('popstate', (e) => {
  closeSheets();
  let id = e.state?.screen || 'home';
  if (id === 'scan' || id === 'camera' || (id === 'report' && !state.result)) id = 'home';
  show(id);
  if (id === 'home') renderHistory();
});

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

// ======================================================================
// Início
// ======================================================================
function setSex(sex) {
  state.sex = sex;
  store.set('goat.sex', sex);
  $$('.seg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sex === sex)));
}
$$('.seg button').forEach((b) => b.addEventListener('click', () => setSex(b.dataset.sex)));
setSex(state.sex);

$('#btn-scan').addEventListener('click', openCamera);
$('#btn-upload').addEventListener('click', pickFile);
$('#btn-history-top').addEventListener('click', () => $('#history').scrollIntoView({ behavior: 'smooth' }));
$('#btn-clear-history').addEventListener('click', () => {
  if (!confirm('Apagar todas as análises salvas neste aparelho?')) return;
  history.clear();
  renderHistory();
});

function renderHistory() {
  const items = history.list();
  $('#history').hidden = !items.length;
  $('#btn-history-top').hidden = items.length < 2;
  const ul = $('#history-list');
  ul.innerHTML = '';
  for (const it of items) {
    const li = document.createElement('li');
    const d = new Date(it.date);
    li.innerHTML = `
      <button class="history-item">
        <img alt="" src="${it.avatar}">
        <div class="meta"><b>Formato ${it.shape.toLowerCase()}</b><span>${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} · ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></div>
        <div class="sc">${it.attractiveness}<small>pot. ${it.potential}</small></div>
        <svg class="ic" aria-hidden="true"><use href="#i-chev"/></svg>
      </button>`;
    li.querySelector('button').addEventListener('click', () => {
      state.result = it;
      renderReport(it, { animate: false });
      go('report');
    });
    ul.appendChild(li);
  }
  renderSpark(items);
}

function renderSpark(items) {
  const el = $('#spark');
  if (items.length < 2) { el.hidden = true; return; }
  const pts = [...items].reverse().slice(-12);
  const vals = pts.flatMap((p) => [p.attractiveness, p.potential]);
  const lo = Math.min(...vals) - 4, hi = Math.max(...vals) + 4;
  const W = 300, H = 64;
  const x = (i) => (pts.length === 1 ? W / 2 : 6 + (i * (W - 12)) / (pts.length - 1));
  const y = (v) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12);
  const line = (k) => pts.map((p, i) => `${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
  const first = pts[0].attractiveness, last = pts[pts.length - 1].attractiveness;
  const diff = last - first;
  el.hidden = false;
  el.innerHTML = `
    <div class="spark-head"><span>Atratividade nas últimas ${pts.length} análises</span><b class="${diff >= 0 ? 'c-green' : 'c-red'}">${diff >= 0 ? '+' : ''}${diff}</b></div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Evolução da atratividade de ${first} para ${last}">
      <polyline points="${line('potential')}" fill="none" stroke="#3dd68c" stroke-opacity=".35" stroke-width="2" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
      <polyline points="${line('attractiveness')}" fill="none" stroke="#f2f4f5" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.attractiveness)}" r="3" fill="#f2f4f5"/>`).join('')}
    </svg>`;
}

// ======================================================================
// Câmera e upload
// ======================================================================
const video = $('#video');

async function openCamera() {
  warmUp();
  if (!navigator.mediaDevices?.getUserMedia) { pickFile(); return; }
  go('camera');
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    if (!$('#camera').classList.contains('is-active')) { stopCamera(); return; }
    video.srcObject = state.stream;
    await video.play().catch(() => {});
  } catch (err) {
    console.warn(err);
    window.history.back();
    toast('Não foi possível abrir a câmera. Toque em "Enviar uma foto".', 3600);
  }
}

function stopCamera() {
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = null;
  video.srcObject = null;
  $('#countdown').hidden = true;
}

function pickFile() {
  warmUp();
  $('#file').click();
}

$('#btn-cam-close').addEventListener('click', () => window.history.back());
$('#btn-cam-gallery').addEventListener('click', pickFile);
$('#btn-cam-timer').addEventListener('click', (e) => {
  state.timer = !state.timer;
  e.currentTarget.setAttribute('aria-pressed', String(state.timer));
  toast(state.timer ? 'Temporizador de 3 s ligado' : 'Temporizador desligado', 1400);
});
$('#btn-shutter').addEventListener('click', async () => {
  if (!video.videoWidth) return;
  if (state.timer) {
    const cd = $('#countdown');
    cd.hidden = false;
    for (const n of [3, 2, 1]) {
      cd.textContent = n;
      await sleep(900);
      if (!state.stream) return;
    }
    cd.hidden = true;
  }
  const w = video.videoWidth, h = video.videoHeight;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(w, 0);
  g.scale(-1, 1); // igual ao preview (espelhado)
  g.drawImage(video, 0, 0, w, h);
  const flash = document.createElement('div');
  flash.className = 'flash';
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 400);
  startAnalysis(c, { replace: true });
});

$('#file').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  try {
    const c = await fileToCanvas(f);
    startAnalysis(c, { replace: $('#camera').classList.contains('is-active') });
  } catch (err) {
    console.warn(err);
    toast('Não consegui abrir essa imagem. Tente outra (JPG ou PNG).', 3200);
  }
});

async function fileToCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const max = 1600;
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

let warmed = false;
function warmUp() {
  if (warmed) return;
  warmed = true;
  loadVision().catch(() => { warmed = false; });
}

// ======================================================================
// Escaneamento
// ======================================================================
const STEPS = [
  'Carregando IA no aparelho',
  'Mapeando 478 pontos faciais',
  'Medindo maxilar e maçãs do rosto',
  'Analisando olhos e simetria',
  'Lendo textura da pele',
  'Segmentando o cabelo',
  'Calculando seu potencial',
];

async function startAnalysis(photo, { replace = false, force = false, reuse = null } = {}) {
  const token = ++state.scanToken;
  if (!reuse) go('scan', { replace });
  else show('scan');
  const alive = () => token === state.scanToken && $('#scan').classList.contains('is-active');

  const steps = $('#scan-steps');
  steps.innerHTML = STEPS.map((s) => `<li><span class="dot"><svg class="ic"><use href="#i-check"/></svg></span>${s}</li>`).join('');
  steps.hidden = false;
  $('#scan-error').hidden = true;
  const setStep = (i) => {
    [...steps.children].forEach((li, k) => {
      li.classList.toggle('done', k < i);
      li.classList.toggle('active', k === i);
    });
  };
  const setPct = (p) => {
    $('#scan-bar').style.width = `${p}%`;
    $('#scan-pct').textContent = Math.round(p);
  };

  const view = createScanView($('#scan-canvas'), photo);
  view.start();
  $('#scan-line').classList.add('run');
  setStep(0);
  setPct(0);

  let det = reuse?.det;
  let result = reuse?.result;
  try {
    if (!det) {
      let p = 0;
      const creep = setInterval(() => { p = Math.min(14, p + 0.7); setPct(p); }, 120);
      try {
        det = await detect(photo);
      } finally {
        clearInterval(creep);
      }
    }
  } catch (err) {
    console.error(err);
    if (!alive()) return;
    view.stop();
    return scanError('Não foi possível carregar a análise', 'Verifique sua conexão com a internet (os modelos são baixados só na primeira vez) e tente de novo.');
  }
  if (!alive()) { view.stop(); return; }

  if (!det.landmarks) {
    view.stop();
    return scanError('Não encontramos um rosto', 'Use uma foto de frente, bem iluminada, com o rosto inteiro aparecendo.');
  }
  if (!result) result = analyze({ canvas: photo, landmarks: det.landmarks, hairMask: det.hairMask, sex: state.sex });

  if (result.warnings.includes('profile') && !force) {
    view.stop();
    state.pending = { photo, det, result };
    return scanError('Seu rosto está de lado', 'Para medir as proporções direito, olhe reto para a câmera.', true);
  }

  view.setDetection(det, result);
  const plan = [
    [1, 'mesh', 900],
    [2, 'jaw', 800],
    [3, 'eyes', 800],
    [4, 'skin', 700],
    [5, 'hair', 700],
    [6, 'final', 650],
  ];
  for (const [i, phase, ms] of plan) {
    if (!alive()) { view.stop(); return; }
    setStep(i);
    view.setPhase(phase);
    const from = 14 + ((i - 1) / 6) * 86, to = 14 + (i / 6) * 86;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      setPct(from + ((performance.now() - t0) / ms) * (to - from));
      await sleep(40);
      if (!alive()) { view.stop(); return; }
    }
  }
  setStep(STEPS.length);
  setPct(100);
  await sleep(250);
  view.stop();
  $('#scan-line').classList.remove('run');
  if (!alive()) return;

  const saved = {
    ...stripRaw(result),
    id: Date.now(),
    date: new Date().toISOString(),
    avatar: makeAvatar(photo, det.landmarks),
  };
  history.add(saved);
  state.result = saved;
  renderReport(saved, { animate: true });
  go('report', { replace: true });
}

function stripRaw(r) {
  const { raw, ...rest } = r;
  return rest;
}

function scanError(title, text, allowForce = false) {
  $('#scan-line').classList.remove('run');
  $('#scan-steps').hidden = true;
  $('#scan-error').hidden = false;
  $('#scan-error-title').textContent = title;
  $('#scan-error-text').textContent = text;
  $('#btn-force').hidden = !allowForce;
}

$('#btn-retry').addEventListener('click', () => window.history.back());
$('#btn-force').addEventListener('click', () => {
  const p = state.pending;
  if (!p) return;
  state.pending = null;
  startAnalysis(p.photo, { force: true, reuse: { det: p.det, result: p.result } });
});

function makeAvatar(photo, lm) {
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const p of lm) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const W = photo.width, H = photo.height;
  const w = (maxX - minX) * W, h = (maxY - minY) * H;
  // Quadrado em volta do rosto, sem sair da foto (evita faixas vazias).
  const size = Math.min(Math.max(w, h) * 1.4, W, H);
  const clampC = (v, lim) => Math.min(lim - size / 2, Math.max(size / 2, v));
  const cx = clampC(((minX + maxX) / 2) * W, W);
  const cy = clampC(((minY + maxY) / 2) * H - h * 0.06, H);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  c.getContext('2d').drawImage(photo, cx - size / 2, cy - size / 2, size, size, 0, 0, 256, 256);
  return c.toDataURL('image/jpeg', 0.82);
}

/** Desenha a foto + malha facial animada no canvas da tela de escaneamento. */
function createScanView(canvas, photo) {
  const g = canvas.getContext('2d');
  let raf = 0, running = false;
  let det = null, phase = 'idle', phaseT = 0;
  let cam = null, camFrom = null, camT = 0;
  let hairImg = null;

  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
    }
    return { W: canvas.width, H: canvas.height, dpr };
  };

  const coverCam = (W, H) => {
    const s = Math.max(W / photo.width, H / photo.height);
    return { s, cx: photo.width / 2, cy: photo.height / 2 };
  };

  function faceCam(W, H) {
    const lm = det.landmarks;
    let minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (const p of lm) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const fw = (maxX - minX) * photo.width, fh = (maxY - minY) * photo.height;
    const s = Math.min((W * 0.64) / fw, (H * 0.72) / fh);
    const base = coverCam(W, H);
    const sc = Math.max(s, base.s); // a foto sempre cobre a tela inteira
    const hw = W / (2 * sc), hh = H / (2 * sc);
    const clampC = (v, half, lim) => Math.min(lim - half, Math.max(half, v));
    return {
      s: sc,
      cx: clampC(((minX + maxX) / 2) * photo.width, hw, photo.width),
      cy: clampC(((minY + maxY) / 2) * photo.height - fh * 0.04, hh, photo.height),
    };
  }

  const ease = (t) => 1 - (1 - t) ** 3;

  function frame(now) {
    if (!running) return;
    const { W, H, dpr } = size();
    const target = det ? faceCam(W, H) : coverCam(W, H);
    if (!cam) cam = target;
    let c = cam;
    if (det && camFrom) {
      const t = ease(Math.min(1, (now - camT) / 700));
      c = { s: camFrom.s + (target.s - camFrom.s) * t, cx: camFrom.cx + (target.cx - camFrom.cx) * t, cy: camFrom.cy + (target.cy - camFrom.cy) * t };
    } else c = target;
    cam = c;

    const X = (x) => (x - c.cx) * c.s + W / 2;
    const Y = (y) => (y - c.cy) * c.s + H / 2;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.drawImage(photo, X(0), Y(0), photo.width * c.s, photo.height * c.s);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(0, 0, W, H);

    if (det) {
      const lm = det.landmarks;
      const px = (i) => X(lm[i].x * photo.width);
      const py = (i) => Y(lm[i].y * photo.height);
      const t = (now - phaseT) / 1000;
      const green = (a) => `rgba(61,214,140,${a})`;

      // Malha: revela de cima para baixo na fase "mesh", depois fica sutil.
      let reveal = 1;
      if (phase === 'mesh') reveal = Math.min(1, t / 0.85);
      const top = Math.min(...[10, 109, 338].map(py)), bottom = py(152);
      const ry = top + (bottom - top) * reveal;
      const meshAlpha = phase === 'mesh' ? 0.55 : phase === 'final' ? Math.max(0.12, 0.35 - t * 0.4) : 0.22;
      g.lineWidth = 0.7 * dpr;
      g.strokeStyle = green(meshAlpha);
      g.beginPath();
      for (const { start, end } of det.tesselation) {
        const y1 = py(start), y2 = py(end);
        if (y1 > ry && y2 > ry) continue;
        g.moveTo(px(start), y1);
        g.lineTo(px(end), y2);
      }
      g.stroke();
      g.fillStyle = green(phase === 'mesh' ? 0.9 : 0.45);
      for (let i = 0; i < 468; i += 2) {
        const y = py(i);
        if (y > ry) continue;
        g.fillRect(px(i) - dpr, y - dpr, 2 * dpr, 2 * dpr);
      }

      const k = Math.min(1, t / 0.45); // fade-in das sobreposições
      const label = (txt, x, y) => {
        g.font = `700 ${12 * dpr}px Inter, system-ui, sans-serif`;
        const w = g.measureText(txt).width + 12 * dpr;
        g.fillStyle = `rgba(10,11,12,${0.8 * k})`;
        g.beginPath();
        if (g.roundRect) g.roundRect(x - w / 2, y - 11 * dpr, w, 22 * dpr, 6 * dpr);
        else g.rect(x - w / 2, y - 11 * dpr, w, 22 * dpr);
        g.fill();
        g.fillStyle = `rgba(242,244,245,${k})`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(txt, x, y + dpr);
      };
      const line = (a, b, dashed = false) => {
        g.save();
        g.strokeStyle = green(0.95 * k);
        g.lineWidth = 2 * dpr;
        if (dashed) g.setLineDash([6 * dpr, 5 * dpr]);
        g.beginPath();
        g.moveTo(...a);
        g.lineTo(...b);
        g.stroke();
        g.restore();
        for (const p of [a, b]) {
          g.fillStyle = `rgba(255,255,255,${k})`;
          g.beginPath();
          g.arc(p[0], p[1], 3.2 * dpr, 0, Math.PI * 2);
          g.fill();
        }
      };
      const r = det.result.raw;

      if (phase === 'jaw') {
        line([px(234), py(234)], [px(454), py(454)]);
        label('100%', (px(234) + px(454)) / 2, (py(234) + py(454)) / 2 - 16 * dpr);
        line([px(172), py(172)], [px(397), py(397)]);
        label(`${Math.round(r.jawRatio * 100)}%`, (px(172) + px(397)) / 2, (py(172) + py(397)) / 2 - 16 * dpr);
        line([px(172), py(172)], [px(152), py(152)]);
        line([px(397), py(397)], [px(152), py(152)]);
      }
      if (phase === 'eyes') {
        line([px(33), py(33)], [px(133), py(133)]);
        line([px(362), py(362)], [px(263), py(263)]);
        const sgn = r.canthalTilt >= 0 ? '+' : '−';
        label(`${sgn}${Math.abs(r.canthalTilt).toFixed(1).replace('.', ',')}°`, px(33), py(33) - 22 * dpr);
        line([px(10), py(10) - 20 * dpr], [px(152), py(152) + 10 * dpr], true);
        label(`simetria ${det.result.scores.simetria}`, px(152), py(152) + 30 * dpr);
      }
      if (phase === 'skin') {
        g.fillStyle = green(0.28 * k);
        for (const poly of [[116, 117, 118, 101, 36, 205, 187, 123], [345, 346, 347, 330, 266, 425, 411, 352], [103, 67, 109, 10, 338, 297, 332, 333, 299, 337, 151, 108, 69, 104]]) {
          g.beginPath();
          poly.forEach((i, n) => (n ? g.lineTo(px(i), py(i)) : g.moveTo(px(i), py(i))));
          g.closePath();
          g.fill();
        }
        label(`pele ${det.result.scores.pele}`, px(205), py(205) + 26 * dpr);
      }
      if (phase === 'hair' && hairImg) {
        g.globalAlpha = 0.9 * k;
        g.drawImage(hairImg, X(0), Y(0), photo.width * c.s, photo.height * c.s);
        g.globalAlpha = 1;
        label(`cabelo ${det.result.scores.cabelo}`, px(10), py(10) - 40 * dpr);
      }
      if (phase === 'final') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 8);
        g.strokeStyle = green(0.5 + 0.4 * pulse);
        g.lineWidth = 2.5 * dpr;
        g.beginPath();
        det.faceOval.forEach(({ start, end }) => { g.moveTo(px(start), py(start)); g.lineTo(px(end), py(end)); });
        g.stroke();
      }
    }
    raf = requestAnimationFrame(frame);
  }

  return {
    start() { running = true; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    setDetection(d, result) {
      det = { ...d, result };
      camFrom = cam;
      camT = performance.now();
      if (d.hairMask) {
        const { data, width, height } = d.hairMask;
        const img = new ImageData(width, height);
        for (let i = 0; i < data.length; i++) {
          if (data[i]) { img.data[i * 4] = 61; img.data[i * 4 + 1] = 214; img.data[i * 4 + 2] = 140; img.data[i * 4 + 3] = 175; }
        }
        const hc = document.createElement('canvas');
        hc.width = width; hc.height = height;
        hc.getContext('2d').putImageData(img, 0, 0);
        hairImg = hc;
      }
    },
    setPhase(p) { phase = p; phaseT = performance.now(); },
  };
}

// ======================================================================
// Relatório
// ======================================================================
function mainKeys(sex) {
  return ['maxilar', sex === 'f' ? 'feminilidade' : 'masculinidade', 'pele', 'macas', 'olhos', 'cabelo'];
}

function metricCard(k, v) {
  const col = colorFor(v);
  return `<button class="card metric reveal" data-k="${k}">
    <span class="label">${METRICS[k]}</span>
    <div class="val"><strong class="c-${col}">${v}</strong><span>/100</span></div>
    <div class="bar"><i class="bg-${col}" data-w="${v}"></i></div>
  </button>`;
}

function renderReport(r, { animate }) {
  $('#r-avatar').src = r.avatar;
  $('#r-shape').textContent = `Formato ${r.shape.toLowerCase()}`;

  const warns = (r.warnings || []).filter((w) => WARN_TEXT[w] && !(w === 'turned' && r.warnings.includes('profile')));
  $('#r-warn').hidden = !warns.length;
  $('#r-warn').textContent = warns.map((w) => WARN_TEXT[w]).join(' ');

  const tier = $('#r-tier');
  tier.textContent = r.tier.name;
  tier.className = `tier ${r.tier.tone}`;
  $('#r-top').innerHTML = `Top <b>${r.percentile}%</b> das pessoas`;
  $('#r-gain').innerHTML = `<b>+${r.potential - r.attractiveness}</b> seguindo o plano`;
  $('#r-plan-target').textContent = r.potential;

  $('#r-grid').innerHTML = mainKeys(r.sex).map((k) => metricCard(k, r.scores[k])).join('');
  $('#r-grid2').innerHTML = ['simetria', 'harmonia'].map((k) => metricCard(k, r.scores[k])).join('');
  $$('#r-grid .metric, #r-grid2 .metric').forEach((b) => b.addEventListener('click', () => openSheet(b.dataset.k)));

  $('#r-plan').innerHTML = r.plan.map((p) => `
    <li class="card reveal">
      <div class="plan-head"><b>${p.label}</b><span class="delta">${p.score} → <em>${p.target}</em></span></div>
      <ul>${p.tips.map((t) => `<li>${t}</li>`).join('')}</ul>
    </li>`).join('');

  const nums = [[$('#r-attr'), r.attractiveness], [$('#r-pot'), r.potential]];
  const reveals = $$('#report .reveal');
  const bars = $$('#report .bar i');
  if (!animate) {
    nums.forEach(([el, v]) => { el.textContent = v; });
    reveals.forEach((el) => el.classList.add('in'));
    bars.forEach((b) => { b.style.transition = 'none'; b.style.width = `${b.dataset.w}%`; });
    return;
  }
  nums.forEach(([el, v], i) => countUp(el, v, 1100 + i * 350));
  bars.forEach((b) => { b.style.transition = ''; b.style.width = '0'; });
  reveals.forEach((el, i) => setTimeout(() => el.classList.add('in'), 250 + i * 70));
  setTimeout(() => bars.forEach((b) => { b.style.width = `${b.dataset.w}%`; }), 350);
}

function countUp(el, to, ms) {
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms);
    el.textContent = Math.round(to * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

$('#btn-back').addEventListener('click', () => {
  if (window.history.state?.screen === 'report' && window.history.length > 1) window.history.back();
  else { go('home', { replace: true }); renderHistory(); }
});
$('#btn-new').addEventListener('click', () => { go('home', { replace: true }); renderHistory(); openCamera(); });

// ---------- Detalhes ----------
const NOTES = {
  simetria: ['Ninguém é 100% simétrico — diferenças pequenas são normais e até charmosas.', 'Corte de cabelo e barba podem equilibrar visualmente um lado mais cheio.', 'Mastigue dos dois lados e evite dormir sempre sobre o mesmo lado do rosto.'],
  harmonia: ['As proporções são em grande parte estruturais.', 'Cabelo com volume em cima alonga o rosto; laterais cheias o alargam.', 'Barba pode alongar ou encurtar visualmente o terço inferior.'],
};

function openSheet(k) {
  const r = state.result;
  if (!r) return;
  const v = r.scores[k];
  const col = colorFor(v);
  $('#sheet-title').textContent = METRICS[k];
  $('#sheet-score').textContent = v;
  $('#sheet-score').className = `c-${col}`;
  const bar = $('#sheet-bar');
  bar.className = `bg-${col}`;
  bar.style.width = '0';
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = `${v}%`; }));
  $('#sheet-rows').innerHTML = (r.details?.[k] || []).map(([a, b, c]) => `
    <div><dt>${a}</dt><dd>${b}</dd>${c ? `<small>${c}</small>` : ''}</div>`).join('');
  const tips = r.tips?.[k] || NOTES[k] || [];
  $('#sheet-tips-title').textContent = NOTES[k] ? 'Bom saber' : 'Como melhorar';
  $('#sheet-tips').innerHTML = tips.map((t) => `<li>${t}</li>`).join('');
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
}

function closeSheets() {
  ['#sheet', '#sheet-backdrop', '#share-sheet', '#share-backdrop'].forEach((s) => { $(s).hidden = true; });
}
$('#sheet-backdrop').addEventListener('click', closeSheets);
$('#btn-sheet-close').addEventListener('click', closeSheets);
$('#share-backdrop').addEventListener('click', closeSheets);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

// ---------- Compartilhar ----------
async function openShare() {
  const r = state.result;
  if (!r) return;
  try {
    if (state.share?.id !== r.id) {
      toast('Gerando imagem…', 1200);
      if (state.share) URL.revokeObjectURL(state.share.url);
      const img = await renderShareImage(r);
      state.share = { id: r.id, ...img, file: new File([img.blob], 'goat-relatorio.png', { type: 'image/png' }) };
    }
    $('#share-preview').src = state.share.url;
    $('#btn-share-download').href = state.share.url;
    const canShare = !!navigator.canShare?.({ files: [state.share.file] });
    $('#btn-share-native').hidden = !canShare;
    $('#share-sheet').hidden = false;
    $('#share-backdrop').hidden = false;
  } catch (err) {
    console.error(err);
    toast('Não consegui gerar a imagem.');
  }
}
$('#btn-share').addEventListener('click', openShare);
$('#btn-share-2').addEventListener('click', openShare);
$('#btn-share-native').addEventListener('click', async () => {
  const r = state.result;
  try {
    await navigator.share({
      files: [state.share.file],
      text: `Meu potencial no GOAT: ${r.potential} 🐐 (hoje: ${r.attractiveness})`,
    });
  } catch (err) {
    if (err?.name !== 'AbortError') toast('Compartilhamento indisponível — use "Baixar imagem".');
  }
});

// ======================================================================
// Boot
// ======================================================================
window.history.replaceState({ screen: 'home' }, '', location.pathname + location.search);
renderHistory();
const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
idle(() => warmUp(), { timeout: 4000 });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
