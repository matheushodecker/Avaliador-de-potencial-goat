// Índices da malha facial do MediaPipe (478 pontos). "R" = lado direito da pessoa
// (aparece à esquerda da imagem), "L" = lado esquerdo.

export const I = {
  top: 10, chin: 152, glabella: 9,
  noseTip: 1, subnasale: 2, alaR: 64, alaL: 294,
  upperLip: 0, lowerLip: 17, lipInUp: 13, lipInLow: 14, mouthR: 61, mouthL: 291,
  cheekR: 234, cheekL: 454,          // zigomático (largura máxima)
  midR: 58, midL: 288,               // abaixo das maçãs (altura do nariz)
  jawR: 172, jawL: 397,              // ângulo da mandíbula (gônio)
  jawLowR: 136, jawLowL: 365,
  chinR: 176, chinL: 400,
  upJawR: 93, upJawL: 323,
  lowJawR: 149, lowJawL: 378,
  foreR: 54, foreL: 284, foreTopR: 103, foreTopL: 332, foreInR: 109, foreInL: 338,
  eyeOutR: 33, eyeInR: 133, eyeOutL: 263, eyeInL: 362,
  lidUpR: 159, lidLowR: 145, lidUpL: 386, lidLowL: 374,
  irisR: 468, irisL: 473,
  browR: 105, browL: 334, browLowR: 52, browLowL: 282, browMidR: 66, browMidL: 296,
};

export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

export const MIDLINE = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 2, 164, 0, 13, 14, 17, 18, 200, 199, 175, 152];

export const PAIRS = [
  [33, 263], [133, 362], [159, 386], [145, 374], [468, 473], [105, 334], [107, 336], [70, 300], [46, 276],
  [61, 291], [40, 270], [37, 267], [84, 314], [234, 454], [93, 323], [132, 361], [58, 288], [172, 397],
  [136, 365], [150, 379], [149, 378], [176, 400], [148, 377], [127, 356], [162, 389], [21, 251], [54, 284],
  [103, 332], [67, 297], [109, 338], [64, 294], [98, 327], [129, 358], [116, 345], [123, 352], [117, 346],
  [50, 280], [205, 425], [187, 411], [147, 376],
];

export const REGIONS = {
  forehead: [103, 67, 109, 10, 338, 297, 332, 333, 299, 337, 151, 108, 69, 104],
  cheekR: [116, 117, 118, 101, 36, 205, 187, 123],
  cheekL: [345, 346, 347, 330, 266, 425, 411, 352],
  underEyeR: [25, 110, 24, 23, 22, 26, 112, 233, 232, 231, 230, 229, 228, 31],
  underEyeL: [255, 339, 254, 253, 252, 256, 341, 453, 452, 451, 450, 449, 448, 261],
};
