// Carrega os modelos do MediaPipe (rodam 100% no navegador, nada é enviado a servidores).

const MP_VERSION = '0.10.21';
const CDNS = [
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`,
  `https://unpkg.com/@mediapipe/tasks-vision@${MP_VERSION}`,
];

export const MODELS = {
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  hair: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite',
};

let loading = null;

async function importBundle() {
  let lastErr;
  for (const base of CDNS) {
    try {
      const mod = await import(`${base}/vision_bundle.mjs`);
      return { mod, base };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export function loadVision() {
  if (loading) return loading;
  loading = (async () => {
    const { mod, base } = await importBundle();
    const fileset = await mod.FilesetResolver.forVisionTasks(`${base}/wasm`);

    const face = await mod.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELS.face, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 3,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
    });

    // O cabelo é opcional: se o modelo falhar, a análise continua com uma estimativa.
    let hair = null;
    try {
      hair = await mod.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODELS.hair, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
        outputConfidenceMasks: false,
      });
    } catch (err) {
      console.warn('Segmentador de cabelo indisponível', err);
    }

    return {
      face,
      hair,
      tesselation: mod.FaceLandmarker.FACE_LANDMARKS_TESSELATION,
      faceOval: mod.FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,
    };
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

/** Roda os modelos numa imagem (canvas). Retorna landmarks do maior rosto + máscara de cabelo. */
export async function detect(canvas) {
  const v = await loadVision();
  const res = v.face.detect(canvas);
  const faces = res.faceLandmarks || [];
  if (!faces.length) return { faces: 0 };

  // Escolhe o maior rosto da foto.
  let best = faces[0];
  let bestArea = 0;
  for (const lm of faces) {
    let minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (const p of lm) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    const area = (maxX - minX) * (maxY - minY);
    if (area > bestArea) { bestArea = area; best = lm; }
  }

  let hairMask = null;
  if (v.hair) {
    try {
      const seg = v.hair.segment(canvas);
      const m = seg.categoryMask;
      if (m) {
        hairMask = { data: new Uint8Array(m.getAsUint8Array()), width: m.width, height: m.height };
      }
      seg.close?.();
    } catch (err) {
      console.warn('Falha ao segmentar cabelo', err);
    }
  }

  return { faces: faces.length, landmarks: best, hairMask, tesselation: v.tesselation, faceOval: v.faceOval };
}
