// @ts-nocheck
/* eslint-disable */
// Court-card line art (J / Q / K): original monoline figures. Colour via currentColor.
let FACE_ART: Record<"J" | "Q" | "K", string> = {} as any;

  function card(id: string, half: string, mirror: boolean) {
    var inner = mirror ? '<g transform="matrix(-1 0 0 1 100 0)">' + half + '</g>' : half;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150" preserveAspectRatio="xMidYMid meet" ' +
      'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
      '<defs>' +
        '<clipPath id="' + id + '-clip"><polygon points="0,0 100,0 100,63.4 0,79.6"/></clipPath>' +
        '<g id="' + id + '-half" clip-path="url(#' + id + '-clip)">' + inner + '</g>' +
      '</defs>' +
      '' +
      '<use href="#' + id + '-half" xlink:href="#' + id + '-half" xmlns:xlink="http://www.w3.org/1999/xlink"/>' +
      '<use href="#' + id + '-half" xlink:href="#' + id + '-half" xmlns:xlink="http://www.w3.org/1999/xlink" transform="rotate(180 50 75)"/>' +
      // diagonal sash (rotationally symmetric pair of lines) + centre lozenge
      '<path d="M4.5 79 L95.5 65.2 M4.5 85 L95.5 71.2" stroke-width="1"/>' +
      '<path d="M50 71.2 L53.5 75 L50 78.8 L46.5 75 Z" stroke-width="1"/>' +
      '<circle cx="50" cy="75" r="0.9" fill="currentColor" stroke="none"/>' +
      '</svg>';
  }

  function dot(x, y, r) {
    return '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 1.1) + '" fill="currentColor" stroke="none"/>';
  }

  /* ---------------- KING ---------------- */
  var king =
    // crown
    '<path d="M36 24 H62 M36 20 H62 M36 24 V20 L37 11 L43 17 L49 8.5 L55 17 L61 11 L62 20 V24"/>' +
    dot(37, 11, 1.4) + dot(49, 8.5, 1.5) + dot(61, 11, 1.4) + dot(49, 22, 0.9) + dot(42.5, 22, 0.7) + dot(55.5, 22, 0.7) +
    // profile: brow, nose, upper lip
    '<path d="M37 24 C36.2 26.5 35.2 28.2 34.2 30 L31 35.2 C31 36.4 32.4 37.2 34.2 37.2"/>' +
    // eye + brow
    '<path d="M38 29.6 Q40.2 28 42.4 29.6"/>' + dot(40.2, 29.7, 0.7) +
    '<path d="M37.4 26.9 Q40.4 25.4 43.4 27"/>' +
    // moustache
    '<path d="M34.2 37.4 Q38.5 36.6 41.5 39.2 Q38 41.2 35 40.2"/>' +
    // beard
    '<path d="M35 40.2 C34.6 47 37.6 53 44 57.5 C49 52.5 54.5 46 55.5 37.5"/>' +
    '<path d="M38.8 43 Q40.6 49 43.6 54 M43.6 42 Q46 47.6 47.2 52.4 M48.4 40.6 Q50.4 45 50.6 48.6"/>' +
    // ear + hair
    '<path d="M53 29 Q57.2 29 56.2 33.2 Q55.2 35.4 53 34.4"/>' +
    '<path d="M62 24 Q66.4 28 62.4 31.6 Q66.6 35 61.6 38.6 Q64 42 58.4 43.4 L55.5 41"/>' +
    // sceptre (broken where the fist grips it)
    '<circle cx="25" cy="20" r="3.4"/>' +
    '<path d="M25 16.6 V11.5 M22.8 13.6 H27.2 M24.9 23.4 L24.6 54.2 M24.3 63.2 L24 80 M21.8 29.5 H27.8 M22.2 32 H27.4"/>' +
    // fist
    '<path d="M20 57 Q19.4 62.4 22.4 63.4 L28.4 63.4 Q31.2 62.4 30.4 57.4 Q29.6 54.2 25.4 54.2 Q20.8 54.2 20 57 Z"/>' +
    '<path d="M21 59.2 H29.6 M21.2 61.4 H29.4"/>' +
    // sleeve + cuff
    '<path d="M30.6 55.6 L31.4 63.6 M30.6 55.6 C35 54.4 39.4 55.6 43 58 M31.4 63.6 C36 64.4 40.6 66.4 44 69.6"/>' +
    // robe, ermine collar
    '<path d="M55 43.6 C60 51.6 70 55 80 58 C88 61 92 67 93.4 76"/>' +
    '<path d="M44 57.5 C52 60.6 60 57 66.4 52"/>' +
    dot(50, 60.2, 0.9) + dot(56.4, 58.8, 0.9) + dot(62, 55.6, 0.9) +
    '<path d="M47 59.6 C48.6 64 49.6 70 50 78"/>' +
    '<path d="M58 66 L64.5 61.5 L71 66 M58 72 L64.5 67.5 L71 72 M76 62 L80 59.6 L84 62"/>';

  /* ---------------- QUEEN ---------------- */
  var petals = '';
  for (var i = 0; i < 5; i++) {
    petals += '<path transform="rotate(' + (i * 72) + ' 25 22)" d="M25 22 C22.4 19 23 15.4 25 15 C27 15.4 27.6 19 25 22 Z"/>';
  }
  var queen =
    // tiara
    '<path d="M37.6 23.2 Q49 18.4 60.6 22.4"/>' +
    '<path d="M40.6 21.4 L42.6 15 L45.6 20 M46.4 19.8 L49 10.8 L51.8 19.6 M52.6 19.8 L55.8 14.4 L57.6 21"/>' +
    dot(42.6, 15, 1.1) + dot(49, 10.8, 1.4) + dot(55.8, 14.4, 1.1) +
    // profile: brow, nose, lips, chin, jaw
    '<path d="M37.8 23.6 C36.6 26.2 35.4 28.2 34.4 30 L31.6 35 C31.6 36.2 33 37 34.6 37 C33.8 38 34 39 35.6 39.2 C34.6 40 35 41.2 36.2 41.6 C36 44.2 38 46.2 41 46.6 C45 47 49 45 52 41"/>' +
    // eye with lash, brow
    '<path d="M38.4 29.6 Q40.6 28 42.8 29.6 M38.4 29.6 L37.4 28.6"/>' + dot(40.5, 29.7, 0.7) +
    '<path d="M37.8 26.8 Q40.6 25.3 43.4 26.7"/>' +
    // neck + necklace
    '<path d="M42 46.8 C42 50 41.6 53 41 56.4 M51.4 42.6 C51.2 47 52 50.6 54 54"/>' +
    '<path d="M41.6 51.2 Q47 55.6 52.8 51.6"/>' + dot(47.2, 55.8, 1) +
    // hair: fringe + flowing locks
    '<path d="M39 23.4 C44 25.4 50 25.6 56.4 24.4"/>' +
    '<path d="M60.6 22.4 C66.6 25 68.4 32 66.4 40 C64.4 48 70 54 74.4 60 C78.4 66 76.6 72 80.4 78"/>' +
    '<path d="M57.8 24.6 C62.4 30 62.6 37.6 59.6 44 C57.4 50 62 56 66.4 62 C70.4 68 68.4 72 70.4 78"/>' +
    '<path d="M55.6 27.2 C58.4 32.4 57.6 38 54.4 42.4 M63.4 30 C65.6 35 63.6 40 61.6 44"/>' +
    // gown
    '<path d="M41 56.4 C36 58 32 62 30.6 68 M41 56.4 Q48 64.6 56 56.6 M54 54 C58 55.2 61 56.6 63 59"/>' +
    '<path d="M48.4 61.6 L48.4 78 M44 66 L48.4 70 L52.8 66 M44 72 L48.4 76 L52.8 72"/>' +
    // flower: rose head, stem, leaves
    petals + dot(25, 22, 1.4) +
    '<path d="M25 28.6 C24.4 36 25.4 44 24.8 54.4 M24.6 63.4 L24.2 80"/>' +
    '<path d="M24.9 42 Q18.6 40.6 17.6 35 Q23.4 36.2 24.9 42 M24.9 50 Q31.2 48 32.4 42.6 Q26.4 44 24.9 50"/>' +
    // hand + sleeve
    '<path d="M20.4 57.6 Q20 54.4 24 54.2 Q29.4 54.2 30 57.6 Q30.4 62.4 26 63.4 Q21.4 63.6 20.4 60.6 Z"/>' +
    '<path d="M21 59.4 H29.4"/>' +
    '<path d="M30 56.4 C35.4 57.6 39.6 61 41.6 67 M30 61.8 C33.6 63.6 36.6 67 38 73"/>';

  /* ---------------- JACK (drawn facing left, mirrored to face right) ---------------- */
  var jack =
    // cap + brim + jewel
    '<path d="M35.4 24.4 Q50 20 64.8 24.2"/>' +
    '<path d="M36.4 23.2 C36 15.6 45.6 11.4 54 12 C61.6 12.6 66.2 17.4 64.4 23.2"/>' +
    dot(50, 18.4, 1.2) +
    // plume
    '<path d="M58 12.6 C63 8.6 73 7.4 82 10.6 C75.6 10.8 69.6 12.4 64.6 16.4"/>' +
    '<path d="M66 10.4 L67.6 13.4 M71 9.2 L72.2 12.2 M76 9 L76.8 11.4"/>' +
    // profile
    '<path d="M37.4 24.6 C36.4 26.6 35.4 28.4 34.4 30 L31.6 34.6 C31.6 35.8 33 36.6 34.6 36.6 C34 37.6 34.2 38.4 35.6 38.6 C34.8 39.6 35.2 40.6 36.2 41 C36 43.6 38 45.2 41.2 45.2 C45.2 45.2 49 43 52 40"/>' +
    '<path d="M35.6 38.6 L37.8 38.8"/>' +
    // eye, brow
    '<path d="M38.4 29.8 Q40.6 28.2 42.8 29.8"/>' + dot(40.6, 29.9, 0.7) +
    '<path d="M37.8 27.2 Q40.6 25.9 43.4 27.2"/>' +
    // ear, curls
    '<path d="M52.4 28.4 Q56.4 28.4 55.4 32.4 Q54.4 34.4 52.4 33.4"/>' +
    '<path d="M58.6 24.6 Q63.4 27.4 60.2 31.2 Q64.2 34.2 59.4 37.2 Q62.2 40.4 56.2 41.4 L52 40"/>' +
    // neck
    '<path d="M42.2 45.2 V53.6 M51.4 41.4 C51.4 46 52 50 53.8 53"/>' +
    // ruff collar
    '<path d="M37.6 55.6 L40.6 52 L43.8 56.4 L47 52 L50.2 56.4 L53.4 52 L56.6 55.6"/>' +
    // tunic
    '<path d="M37.6 55.6 C32.6 57.2 29.8 60.6 29.2 64 M56.6 55.6 C66 57.4 76 60.4 84 66 C88 69 90 72.4 90.6 78"/>' +
    '<path d="M47 59 V78 M54.6 59.6 L54.4 78 M50.8 61.4 L53 65 L50.8 68.6 L48.6 65 Z M50.8 72 V76"/>' +
    '<path d="M64 62 L68 66 L72 62 M64 68 L68 72 L72 68"/>' +
    // halberd: spear point, axe blade, back spike, shaft
    '<path d="M24.6 22.4 L26 9.4 L27.4 22.4 Z"/>' +
    '<path d="M27.2 23 C33.6 21 36 26.6 34.6 33 C32 30.2 29.6 29.8 26.8 30.8"/>' +
    '<path d="M25 24.4 L18.6 21.6 L24.9 28"/>' +
    '<path d="M26 22.4 L25.4 54.2 M25.2 63.4 L24.8 80 M23 33.2 H28.6"/>' +
    // fist + sleeve
    '<path d="M20.4 57 Q19.8 62.4 22.8 63.4 L28.6 63.4 Q31.4 62.4 30.6 57.4 Q29.8 54.2 25.6 54.2 Q21.2 54.2 20.4 57 Z"/>' +
    '<path d="M21.4 59.2 H29.8 M21.6 61.4 H29.6"/>' +
    '<path d="M30.8 56 C33.6 56.6 33 58.6 29.2 64 M30.8 56 C34 55.4 36 55.4 37.6 55.6 M30.6 63.4 C35 64.6 39.4 67.4 42 72"/>';

  FACE_ART = {
    J: card('faceJ', jack, true),
    Q: card('faceQ', queen, false),
    K: card('faceK', king, false)
  };

export { FACE_ART };
