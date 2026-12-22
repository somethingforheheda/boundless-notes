import type { Look, Style } from './portraits'

// Independent silhouettes for ink, cut paper and pixel portraits. Palette/part
// indices are shared, so a saved design can change style without losing edits.
export const inkColors = {
  skin: ['#fffef9', '#f7efe1', '#e7ded0', '#d7cfc2', '#bcb2a4', '#a6988b'],
  color: ['#20211f', '#423732', '#684b40', '#b39872', '#333b48', '#493949', '#344844', '#8d8e88'],
  fabric: ['#2d374b', '#86564d', '#37574e', '#a68747', '#655976', '#20211f', '#496071', '#fffef9', '#804c5d'],
  back: [
    '#eeeae3',
    '#e3ede8',
    '#e3e9f1',
    '#e8e4ed',
    '#f6eed6',
    '#f4e3e3',
    '#e0edee',
    '#f1e2db',
    '#e5eadc',
    '#d9e5eb',
    '#e7e4de',
    '#e2ddee',
  ],
}
export const cutColors = {
  skin: ['#ffca91', '#faaf76', '#ea9159', '#cb7453', '#a25b43', '#754134'],
  color: ['#1d214d', '#512644', '#b73538', '#e98925', '#28245c', '#84246a', '#064f52', '#aba6bb'],
  fabric: ['#4250cf', '#fe513f', '#00716c', '#ffae15', '#8c52de', '#1c2544', '#0586cd', '#fff1c8', '#d43675'],
  back: [
    '#ffe3a6',
    '#91ddc8',
    '#92cafa',
    '#b8b3fc',
    '#fbd349',
    '#ffb9aa',
    '#5cd2cf',
    '#ff9871',
    '#bddc78',
    '#65baf6',
    '#f8d9bd',
    '#dfacf6',
  ],
}
export const pixColors = {
  skin: ['#ffce98', '#f4b37c', '#ed9f6a', '#ca7745', '#a95d40', '#784033'],
  color: ['#282440', '#62383e', '#a3382d', '#d39134', '#2e315c', '#713374', '#1d5153', '#918e9f'],
  fabric: ['#4e62cf', '#ea5652', '#238775', '#dd9133', '#965bc7', '#32324d', '#357fc7', '#fff1d2', '#ce3c79'],
  back: [
    '#ffe3b7',
    '#a5dfca',
    '#b9dff7',
    '#d3c8f7',
    '#ffe99c',
    '#fbcbce',
    '#afe9ec',
    '#ffb29d',
    '#cce893',
    '#87ceff',
    '#dfd7cb',
    '#c9c2ff',
  ],
}
const ink = '#20211f',
  paper = '#fffef9'
const fill = (d: string, c = ink) => (d ? '<path fill="' + c + '" d="' + d + '"/>' : '')
const pen = (d: string, w = 2.45, c = ink) =>
  '<path fill="none" stroke="' + c + '" stroke-width="' + w + '" d="' + d + '"/>'
const outline = (d: string, c = paper, l = ink, w = 2.35) =>
  '<path fill="' + c + '" stroke="' + l + '" stroke-width="' + w + '" d="' + d + '"/>'
const circle = (x: number, y: number, r: number, f = ink, stroke = 'none', width = 0) =>
  '<circle cx="' +
  x +
  '" cy="' +
  y +
  '" r="' +
  r +
  '" fill="' +
  f +
  '" stroke="' +
  stroke +
  '" stroke-width="' +
  width +
  '"/>'
const rect = (x: number, y: number, w: number, h: number, f = ink, r = 0, stroke = 'none', sw = 0) =>
  '<rect x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  w +
  '" height="' +
  h +
  '" fill="' +
  f +
  '" rx="' +
  r +
  '" stroke="' +
  stroke +
  '" stroke-width="' +
  sw +
  '"/>'
const group = (body: string, transform = '') => '<g transform="' + transform + '">' + body + '</g>'
const circles = (list: number[][], c = ink) => list.map(([x, y, r]) => circle(x, y, r, c)).join('')
const lineShapes = [
  'M25 33C25 13 68 11 70 33L70 50C68 76 31 78 26 54Q24 45 25 33Z',
  'M24 37Q22 14 48 17Q73 18 70 40L68 51C64 77 35 75 29 57Z',
  'M25 36Q29 18 52 21Q72 24 70 42L68 56Q66 71 48 71Q24 71 25 51Z',
  'M26 36Q27 18 49 18Q70 18 70 39L69 50Q67 62 53 69Q46 73 37 66Q23 55 26 36Z',
]

function inkHair(h: number, c: string, hat: string) {
  const edge = (d: string) => outline(d, c, ink, 1.65)
  const sheen = (d: string) => pen(d, 1.45, paper)
  const back = [
    edge('M24 45Q18 30 26 23Q33 12 49 15Q77 14 72 43L62 56L29 52Z'),
    edge('M23 42Q12 13 44 12T72 42Z'),
    edge('M15 54L18 29C21 2 72 3 76 29L78 56Q70 64 57 57H32Q20 62 15 54Z'),
    circles(
      [
        [22, 33, 11],
        [21, 25, 8],
        [28, 19, 10],
        [39, 15, 10],
        [52, 14, 8],
        [61, 17, 10],
        [70, 24, 10],
        [74, 34, 9],
        [65, 37, 12],
      ],
      c,
    ) + pen('M12 25q-2-8 6-10M31 11q2-7 8-7M70 12q6 1 7 6', 1.5),
    circle(48, 16, 14, c, ink, 1.8) + edge('M23 45Q12 16 48 13T72 43Z'),
    edge('M13 90C25 65 9 53 18 35C22 3 68 5 75 32C82 48 71 72 85 91Z') +
      pen('M28 21Q15 29 15 53Q15 66 12 72M69 23C82 38 75 59 83 63', 1.5),
    circle(49, 39, 28, c) +
      circle(25, 18, 12, c, ink, 1.7) +
      circle(73, 19, 12, c, ink, 1.7) +
      pen('M14 22Q9 6 24 5M79 8Q87 10 86 23', 1.6),
    '',
    edge('M24 42Q15 34 20 24Q18 14 30 15Q35 4 45 9Q57 4 62 14Q76 13 75 27Q80 35 70 43Z'),
    edge('M18 52Q5 46 14 31Q10 20 29 17C33 8 64 8 68 17Q84 20 80 35Q90 45 81 55Q89 83 55 78H32Q9 85 18 52Z'),
    edge('M22 47Q16 14 50 14T73 47L65 59H33Z'),
    '',
  ][h]
  const bangs = [
    edge(
      'M23 47Q19 31 14 26L21 27Q12 15 18 14L32 17L29 11Q41 8 49 15Q58 7 60 13L58 16Q79 12 74 28L77 25L72 40L67 36L63 26Q54 34 48 29Q38 35 31 30L28 46Z',
    ) + sheen('M27 24Q34 27 41 21M56 19L63 18'),
    edge('M22 43Q9 13 51 12Q74 10 74 37L70 45L64 28L59 24Q46 34 29 32L26 45Z') +
      sheen('M26 25q8-9 22-9M50 24l-9 4'),
    edge('M21 54V31C24 4 72 8 73 35L75 54L67 52L64 32H57L54 26V32H30L28 53Z') +
      sheen('M29 21q4-4 10-4M34 24l-1 4M39 24l-1 4'),
    circles(
      [
        [26, 28, 7],
        [34, 24, 9],
        [46, 22, 7],
        [56, 24, 8],
        [66, 28, 7],
      ],
      c,
    ) + sheen('M23 22q0-5 6-3M47 17q2-6 8-3M64 23q4 0 4 4'),
    edge('M23 40Q17 15 48 14T73 39L68 43L64 32Q51 28 49 20Q39 31 29 32L27 42Z') +
      sheen('M40 10q4-7 11-4M29 26l8-5M59 23l5 4'),
    edge('M21 53Q11 15 48 13Q76 12 74 40Q57 34 47 22Q40 34 26 37Q28 56 22 70Z') +
      sheen('M45 16Q26 22 22 32M52 18Q63 21 67 28'),
    edge('M22 40Q13 14 49 12Q75 11 73 42L68 47L66 30Q53 33 45 21Q38 35 28 32L28 46Z') +
      sheen('M18 17q1-5 5-5M70 12q5-1 7 3M33 26q6-2 8-7'),
    edge('M24 40Q17 12 46 12Q77 12 70 40L66 29H30Z') + sheen('M32 20l2-2M38 21l2-3M47 22l2-2'),
    edge('M22 37Q16 24 29 22Q36 14 54 18Q73 15 72 42L67 34Q59 35 56 28Q52 36 42 30Q36 35 30 31L27 41Z') +
      sheen('M30 21q4-3 8-2M53 16q3-3 7 0'),
    edge('M20 44Q15 14 40 14C60 2 81 23 73 39L68 45Q64 27 57 23Q49 36 31 33Q24 42 25 60L20 57Z') +
      sheen('M36 27q10 1 16-8M20 60l6 6M71 60l-4 8'),
    outline('M21 34C16 1 77 1 75 35Z', hat) +
      outline('M18 29Q37 24 76 28L77 36Q48 34 18 38Z', paper) +
      pen('M31 16L30 25M40 13L39 24M47 13V24M56 13L57 24M63 14L65 25', 1.45, hat === paper ? ink : paper) +
      rect(42, 27, 10, 8),
    '',
  ][h]
  return [back, bangs]
}
function inkFace(l: Look) {
  const c = inkColors.color[l.color],
    skin = inkColors.skin[l.skin],
    cloth = inkColors.fabric[l.fabric]
  const [back, hair] = inkHair(l.hair, c, cloth)
  const seam = l.fabric === 7 ? ink : paper
  const torso = outline('M39 62L38 74Q13 76 8 100H88Q87 79 58 73L57 60Z', skin)
  const shirt = [
    outline('M11 99Q14 78 35 75Q47 89 61 75Q83 80 85 99Z', cloth) +
      pen('M31 78q14 18 33-1M24 86l2 9m44-10-2 9', 1.8, seam),
    outline('M15 98Q16 80 36 74L47 85L59 74Q80 79 82 98Z', cloth) +
      outline('M36 71L48 84L34 87L28 77ZM58 71L48 84L63 87L68 77Z') +
      circle(48, 90, 1.8, seam),
    outline('M8 100Q8 75 38 73L49 82L58 73Q86 76 88 100Z', cloth) +
      outline('M24 80Q14 62 38 73L49 82Q75 64 75 75L71 83L49 88Z', cloth) +
      pen('M27 74L49 84L68 75M43 83v11M55 83v11', 1.6, seam),
    outline('M10 100Q14 77 34 74Q49 87 63 74Q85 78 86 100Z') +
      fill('M18 83l7-6 5 8 35 1 6-9 7 5-6 18H24Z', cloth) +
      circle(28, 88, 1.8, seam) +
      circle(67, 88, 1.8, seam),
    outline('M8 98Q12 76 35 76V69Q45 75 61 69V76Q85 76 87 98Z', cloth) + pen('M38 76q8 6 20 0', 1.7, seam),
  ][l.shirt]
  const ears =
    outline('M27 39C14 32 13 53 28 53M69 41C83 34 83 53 68 53', skin) + pen('M20 43l4 4M75 43l-4 4', 1.7)
  const detail = [
    '',
    [
      [30, 54],
      [34, 53],
      [37, 55],
      [59, 54],
      [63, 53],
      [66, 55],
    ]
      .map(([x, y]) => circle(x, y, 1))
      .join(''),
    circle(21, 53, 2.8, paper, ink, 1.8) + circle(74, 53, 2.8, paper, ink, 1.8),
    fill('M26 49Q33 60 43 53H54Q63 59 69 49L67 61Q64 74 48 72Q31 73 27 60Z', c) +
      fill('M37 57Q47 53 59 57Q48 69 37 57Z', skin),
    fill('M48 53C41 51 41 55 37 55Q40 59 48 56Q57 59 60 55C54 55 54 51 48 53Z', c),
    pen('M28 54l2-4m2 4 2-4m27 4 2-4m2 4 2-4', 1.55, '#ae6755'),
  ][l.detail]
  const eye = (x: number, closed: boolean) =>
    closed
      ? pen('M' + (x - 4) + ' 44q4-6 8 0', 2.5)
      : l.eyes === 3
        ? pen('M' + (x - 3) + ' 45q3 2 6 0', 2.2)
        : circle(x, 44, 2.2)
  const eyes =
    eye(36, l.eyes === 1) +
    eye(59, l.eyes === 1 || l.eyes === 2) +
    pen('M31 38q4-3 10-1M55 36q5-2 9 1', 2.05) +
    pen('M48 42l-3 9 5 .5', 2)
  const mouth = [
    pen('M39 57q9 8 18-1', 2.25),
    outline('M39 56Q49 58 57 56Q49 69 39 56Z', paper),
    pen('M43 59q5 3 10-1', 2.2),
    pen('M44 59H53', 2.2),
    circle(48, 59, 3, paper, ink, 2),
  ][l.mouth]
  const rim = l.frames === 3 ? '#93672f' : ink
  const glasses =
    l.frames === 0
      ? ''
      : l.frames === 4
        ? fill('M23 38Q35 36 46 39H50Q62 36 73 38L70 48Q60 56 52 46L50 42H46Q41 55 28 49Z') +
          pen('M31 44l4-4M56 44l4-4', 1.8, paper)
        : l.frames === 2
          ? rect(25, 38, 19, 14, 'none', 4, ink, 2.2) +
            rect(51, 38, 19, 14, 'none', 4, ink, 2.2) +
            pen('M44 43h7', 2)
          : circle(35, 44, 9, 'none', rim, 2.2) +
            circle(60, 44, 9, 'none', rim, 2.2) +
            pen('M44 44q4-3 7 0M26 43l-5-2M69 43l4-2', 2.25, rim)
  return (
    rect(0, 0, 96, 96, inkColors.back[l.back]) +
    group(
      back +
        torso +
        shirt +
        ears +
        outline(lineShapes[l.face], skin, ink, 2.1) +
        hair +
        eyes +
        detail +
        mouth +
        glasses,
      'rotate(' + [-4, 3, -2, 4][l.face] + ' 48 48)',
    )
  )
}
function graphic(l: Look) {
  const { skin: k, hair: h, frames } = l
  const bg = cutColors.back[l.back],
    skin = cutColors.skin[k],
    hair = cutColors.color[l.color],
    cloth = cutColors.fabric[l.fabric]
  const shadow = ['#ec8153', '#cc6443', '#af4e48', '#954039', '#763947', '#552c31'][k]
  const black = '#1e183a',
    cream = '#fff1c8',
    seam = l.fabric === 7 ? black : cream
  const rear = [
    fill('M15 46L6 26L27 24L20 5L48 14L66 6L68 23L89 24L71 45Z', hair),
    fill('M18 41Q10 7 49 8L80 15L70 41Z', hair),
    fill('M12 60V36Q12 8 44 8Q75 8 75 36V60Z', hair),
    circles(
      [
        [18, 39, 14],
        [26, 22, 16],
        [45, 15, 13],
        [62, 23, 15],
        [69, 37, 11],
        [41, 30, 20],
      ],
      hair,
    ),
    circle(37, 37, 28, hair) + circle(29, 13, 17, hair),
    fill('M13 43C13 0 75 0 75 34V74L84 85H11L21 62Z', hair),
    circle(22, 21, 15, hair) + circle(65, 18, 14, hair) + circle(44, 37, 31, hair),
    fill('M21 43C8 3 73-1 72 36Z', hair),
    circles(
      [
        [23, 31, 14],
        [35, 21, 13],
        [55, 22, 16],
        [67, 30, 8],
        [33, 36, 14],
      ],
      hair,
    ),
    circles(
      [
        [16, 56, 13],
        [26, 31, 19],
        [46, 27, 20],
        [60, 28, 15],
        [71, 53, 14],
        [17, 70, 11],
        [26, 47, 14],
      ],
      hair,
    ),
    fill('M15 42Q14 11 43 11T71 46V61L24 59Z', hair),
    '',
  ][h]
  const top =
    fill('M-3 103Q7 68 44 68Q72 68 94 102Z', cloth) +
    fill('M30 52L50 45L54 77L32 75Z', skin) +
    fill('M31 59L51 61L32 73Z', shadow) +
    [
      pen('M27 70Q39 87 58 72', 5, seam),
      fill('M25 67L43 77L55 68L67 72L57 86L43 77L31 87L16 73Z', seam),
      fill('M31 70L40 79L56 67L79 70L45 92L4 68Z', cloth) +
        pen('M31 80V95M52 81V98', 2.5, seam) +
        pen('M18 73L41 84L68 71', 2.5, black),
      fill('M25 69L51 81L57 70L66 74L56 87L30 95L18 75Z', seam) +
        fill('M12 83L19 73L29 83L63 83L70 76L76 80L68 97H23Z', cloth),
      fill('M24 67H62V82H24Z', cloth) + pen('M22 75L54 81', 3, seam),
    ][l.shirt]
  const face =
    fill(
      [
        'M25 28C25 7 73 7 72 38V43L79 53H71Q71 70 57 70H46Q29 68 25 50Z',
        'M24 33C29 6 72 7 72 38V43L78 52H71Q69 72 55 72Q30 70 24 50Z',
        'M22 31Q22 12 46 13Q71 14 71 34V43L79 53H71V66Q71 70 65 70H44Q23 68 22 48Z',
        'M23 30Q26 9 49 13Q72 15 72 43L79 52L71 53L67 64L55 73L29 62L22 45Z',
      ][l.face],
      skin,
    ) + fill('M57 34L53 53H66Z', shadow)
  const bangs = [
    fill('M19 47L25 19L55 17L80 24L66 30L49 26L40 37L29 33L29 54Z', hair),
    fill('M18 42Q10 3 58 9L80 19L63 26L54 23Q46 36 30 35L27 51Z', hair),
    fill('M17 50L15 29Q23 7 52 12L69 19L75 30H58L53 24V30H37L29 48Z', hair),
    circle(32, 27, 13, hair) + circle(46, 21, 12, hair) + circle(65, 24, 8, hair),
    fill('M18 47Q16 10 44 9L58 12L72 29L52 23Q41 36 33 34L27 48Z', hair),
    fill('M14 48L20 21L54 11L74 29Q56 25 53 19Q46 40 33 43L23 60Z', hair),
    fill('M15 41C12 9 65 10 70 28Q59 37 50 22Q41 42 29 39L26 52Z', hair),
    fill('M20 43Q14 11 47 10Q70 11 72 24L36 27L32 43Z', hair),
    circles(
      [
        [40, 20, 12],
        [56, 18, 12],
        [25, 28, 12],
        [19, 37, 8],
      ],
      hair,
    ),
    fill('M12 50C9 15 50-7 72 25L56 18Q49 31 34 34L27 57Z', hair) + circle(26, 31, 12, hair),
    fill('M19 40Q28 0 66 16L72 32L29 39L30 53Z', hair) +
      fill('M12 34Q14 3 43 5Q69 5 72 26Z', cloth) +
      fill('M11 30L75 21L78 34L13 43Z', cloth) +
      pen('M14 31L73 23', 1.8, seam) +
      rect(53, 25, 10, 8, seam, 1),
    '',
  ][h]
  const ear = circle(26, 46, 8, skin) + pen('M22 45L27 47', 2, shadow)
  const eye = (x: number, closed: boolean) =>
    closed
      ? pen('M' + (x - 4) + ' 42q4-6 8 0', 2.7, black)
      : l.eyes === 3
        ? pen('M' + (x - 3) + ' 42h6', 2.7, black)
        : circle(x, 42, 2.4, black)
  const eyes =
    eye(42, l.eyes === 1) +
    eye(66, l.eyes === 1 || l.eyes === 2) +
    (h === 10 ? '' : pen('M37 35l10-2M63 32l6 2', 2.65, black))
  const rim = frames === 3 ? (k > 2 ? '#ffd374' : '#895215') : black
  const specs =
    frames === 0
      ? ''
      : frames === 2
        ? rect(32, 35, 19, 14, 'none', 3, black, 2.8) +
          rect(59, 34, 14, 14, 'none', 3, black, 2.8) +
          pen('M51 40h8M31 40H25', 2.7, black)
        : frames === 4
          ? fill('M30 36H77L72 49H62L59 41H54L49 50H36Z', black) + pen('M38 44l4-5M64 43l4-4', 1.7, cream)
          : circle(42, 42, 10, 'none', rim, frames === 3 ? 2 : 3) +
            circle(67, 41, 8.5, 'none', rim, frames === 3 ? 2 : 3) +
            pen('M52 40h6M32 40H23', 2.4, rim)
  const detail = [
    circle(37, 53, 4.8, k > 2 ? '#cc6c58' : '#fa7457'),
    [0, 1, 2].map((x) => circle(34 + x * 4, x % 2 ? 55 : 53, 1.5, shadow)).join(''),
    circle(22, 54, 5, cream) + circle(22, 54, 2, hair),
    fill('M30 50L47 56L65 56L71 53L70 63Q69 73 56 73H44Q29 68 30 50Z', hair),
    fill('M41 58L53 53L57 55L61 53L69 57L57 58Z', hair),
    rect(30, 50, 15, 6, '#f46e65', 3),
  ][l.detail]
  const lips = l.detail === 3 ? (l.color === 7 ? black : cream) : black
  const mouth = group(
    [
      pen('M48 57q9 7 15-1', 2.6, lips),
      fill('M44 56H65Q54 73 44 56Z', l.detail === 3 ? lips : cream),
      pen('M51 59q6 4 11 0', 2.6, lips),
      pen('M52 60H61', 2.5, lips),
      circle(56, 60, 3.7, lips),
    ][l.mouth],
    l.detail === 3 || l.detail === 4 ? 'translate(0 3)' : '',
  )
  const crown = [0, 1, 2, 4, 5, 6, 9].includes(h) ? fill('M26 24Q39 6 59 15L63 19L43 17Z', hair) : ''
  return rect(0, 0, 96, 96, bg) + rear + top + face + crown + bangs + ear + eyes + detail + mouth + specs
}
// Pixel portraits use authored clusters on a 24 x 24 grid. Adjacent pixels
// are merged into one compound path per color, keeping the little SVGs light.
function pixel(l: Look) {
  const { skin: k, color, hair: h, frames, detail } = l
  const skin = pixColors.skin[k],
    hair = pixColors.color[color],
    cloth = pixColors.fabric[l.fabric]
  const shadow = ['#e9946d', '#cd724e', '#ce7455', '#954639', '#834439', '#532e2a'][k]
  const glow = ['#434266', '#8a5155', '#dc6742', '#f6c54e', '#515486', '#a95693', '#327475', '#c9c9cb'][color]
  const light = [
    '#8697ff',
    '#ff9580',
    '#7dc5a5',
    '#fbc465',
    '#c897ed',
    '#646080',
    '#86b2ee',
    '#ffffff',
    '#e881a6',
  ][l.fabric]
  const dark = '#201b32',
    cream = '#fff1d2',
    seam = l.fabric === 7 ? dark : cream
  const map = Array.from({ length: 24 }, () => Array<string>(24).fill(''))
  function area(x: number, y: number, w: number, height: number, c: string) {
    for (let j = y; j < y + height; j++)
      for (let a = x; a < x + w; a++) if (a >= 0 && a < 24 && j >= 0 && j < 24) map[j][a] = c
  }
  function both(x: number, y: number, w: number, height: number, c: string) {
    area(x, y, w, height, c)
    area(24 - w - x, y, w, height, c)
  }
  function path(coords: number[][], c: string) {
    for (const [x, y, w, height] of coords) area(x, y, w, height, c)
  }
  if (h === 5 || h === 9) {
    area(4, 7, 16, 16, hair)
    area(3, 12, 18, 10, hair)
    both(4, 14, 1, 5, glow)
  }
  if (h === 2) {
    area(4, 7, 16, 10, hair)
    both(5, 14, 1, 3, glow)
  }
  if (h === 4) {
    path(
      [
        [9, 1, 6, 5],
        [8, 2, 8, 3],
      ],
      hair,
    )
    area(10, 2, 3, 1, glow)
  }
  if (h === 6) {
    both(4, 2, 4, 5, hair)
    both(3, 3, 6, 3, hair)
    both(4, 3, 2, 1, glow)
  }
  if (h === 9) {
    both(2, 9, 4, 3, hair)
    both(1, 14, 4, 4, hair)
    both(2, 19, 2, 2, hair)
  }
  path(
    [
      [6, 20, 12, 4],
      [4, 21, 16, 3],
      [3, 22, 18, 2],
    ],
    cloth,
  )
  both(4, 21, 3, 1, light)
  area(10, 17, 4, 4, skin)
  area(10, 18, 4, 2, shadow)
  switch (l.shirt) {
    case 0:
      both(8, 20, 2, 1, seam)
      area(10, 21, 4, 1, seam)
      break
    case 1:
      both(8, 19, 2, 2, seam)
      both(9, 21, 2, 1, seam)
      both(7, 20, 1, 1, seam)
      break
    case 2:
      area(6, 19, 12, 2, cloth)
      area(8, 20, 8, 1, light)
      both(9, 21, 1, 2, seam)
      break
    case 3:
      area(8, 20, 8, 2, seam)
      both(7, 20, 1, 4, dark)
      both(7, 22, 1, 1, cream)
      break
    case 4:
      area(8, 19, 8, 2, cloth)
      area(9, 20, 6, 1, light)
  }
  path(
    [
      [7, 5, 10, 12],
      [6, 7, 12, 10],
      [5, 9, 14, 6],
      [8, 17, 8, 2],
    ],
    skin,
  )
  area(7, 17, 10, 1, shadow)
  area(9, 18, 6, 1, shadow)
  if (l.face === 0) both(5, 14, 1, 2, skin)
  if (l.face === 1) {
    both(6, 15, 1, 2, shadow)
    area(9, 18, 6, 1, skin)
    area(10, 19, 4, 1, shadow)
  }
  if (l.face === 2) {
    both(5, 14, 2, 3, skin)
    area(6, 17, 12, 1, skin)
    area(7, 18, 10, 1, shadow)
  }
  if (l.face === 3) {
    both(6, 14, 1, 3, shadow)
    both(7, 16, 1, 1, shadow)
    area(9, 17, 6, 1, skin)
    area(10, 18, 4, 1, skin)
  }
  both(4, 11, 2, 3, skin)
  both(4, 13, 2, 1, shadow)
  if (h !== 11) {
    path(
      [
        [5, 6, 14, 4],
        [6, 5, 12, 2],
        [8, 4, 8, 2],
      ],
      hair,
    )
    both(5, 9, 2, 3, hair)
  } else {
    area(8, 5, 8, 1, skin)
    area(9, 4, 6, 1, skin)
  }
  switch (h) {
    case 0:
      path(
        [
          [4, 5, 3, 4],
          [7, 2, 3, 3],
          [8, 3, 6, 3],
          [15, 3, 2, 3],
          [17, 5, 3, 3],
          [9, 8, 3, 3],
          [13, 8, 2, 2],
        ],
        hair,
      )
      area(7, 5, 3, 1, glow)
      area(10, 4, 3, 1, glow)
      break
    case 1:
      path(
        [
          [12, 9, 5, 1],
          [13, 8, 4, 1],
          [14, 7, 2, 1],
        ],
        skin,
      )
      area(8, 3, 9, 2, hair)
      area(6, 6, 6, 1, glow)
      area(4, 6, 1, 4, hair)
      break
    case 2:
      area(5, 5, 14, 4, hair)
      area(7, 3, 10, 2, hair)
      area(14, 8, 1, 2, skin)
      both(5, 6, 1, 4, glow)
      break
    case 3:
      path(
        [
          [3, 5, 18, 3],
          [5, 3, 14, 3],
          [7, 2, 4, 3],
          [12, 2, 4, 2],
          [2, 7, 3, 3],
          [19, 7, 3, 3],
          [6, 8, 3, 2],
          [10, 8, 4, 1],
          [15, 8, 3, 2],
        ],
        hair,
      )
      both(6, 4, 2, 1, glow)
      area(10, 5, 3, 1, glow)
      break
    case 4:
      both(8, 8, 2, 2, skin)
      area(10, 7, 4, 3, skin)
      both(7, 6, 2, 1, glow)
      break
    case 5:
      area(10, 8, 6, 2, skin)
      area(12, 7, 3, 2, skin)
      area(7, 9, 3, 1, hair)
      area(8, 3, 8, 1, hair)
      both(5, 6, 1, 3, glow)
      break
    case 6:
      area(9, 7, 6, 3, skin)
      area(10, 7, 4, 2, hair)
      break
    case 7:
      area(7, 8, 10, 2, skin)
      both(8, 6, 1, 1, glow)
      area(11, 6, 2, 1, glow)
      break
    case 8:
      both(4, 6, 1, 4, hair)
      both(6, 4, 4, 1, hair)
      area(11, 3, 5, 2, hair)
      both(8, 9, 2, 1, skin)
      both(7, 5, 2, 1, glow)
      area(12, 7, 1, 1, glow)
      break
    case 9:
      area(5, 4, 13, 3, hair)
      area(8, 3, 9, 2, hair)
      area(14, 7, 3, 3, skin)
      both(4, 6, 2, 4, hair)
      both(5, 7, 1, 2, glow)
      break
    case 10:
      path(
        [
          [5, 6, 14, 3],
          [6, 4, 12, 3],
          [8, 3, 8, 2],
        ],
        cloth,
      )
      area(4, 7, 16, 2, light)
      area(11, 7, 2, 2, seam)
  }
  if (detail === 1) both(6, 14, 2, 1, shadow)
  if (detail === 2) both(4, 14, 1, 2, '#ffea74')
  if (detail === 3) {
    area(6, 14, 12, 3, hair)
    area(7, 17, 10, 1, hair)
    area(8, 18, 8, 1, hair)
    area(9, 14, 6, 3, skin)
  }
  if (detail === 4) {
    area(9, 14, 6, 1, hair)
    both(8, 15, 2, 1, hair)
  }
  if (detail === 5) both(6, 13, 3, 2, k > 2 ? '#c26d57' : '#e9816d')
  if (l.eyes === 1) {
    both(7, 12, 3, 1, dark)
    both(8, 11, 1, 1, dark)
  } else if (l.eyes === 3) {
    both(7, 12, 3, 1, dark)
  } else {
    area(8, 11, 1, 2, dark)
    if (l.eyes === 2) area(14, 12, 3, 1, dark)
    else area(15, 11, 1, 2, dark)
  }
  switch (l.mouth) {
    case 0:
      area(11, 16, 2, 1, dark)
      both(10, 15, 1, 1, dark)
      break
    case 1:
      area(10, 15, 4, 2, dark)
      area(10, 15, 4, 1, cream)
      break
    case 2:
      area(11, 16, 3, 1, dark)
      area(14, 15, 1, 1, dark)
      break
    case 3:
      area(10, 16, 4, 1, dark)
      break
    case 4:
      area(11, 15, 2, 2, dark)
  }
  if (frames) {
    const edge = frames === 3 ? (k > 2 ? '#fbd37a' : '#925716') : dark
    both(6, 10, 5, 1, edge)
    both(6, 13, 5, 1, edge)
    both(5, 11, 1, 2, edge)
    both(10, 11, 1, 2, edge)
    area(11, 11, 2, 1, edge)
    if (frames === 2) {
      both(5, 10, 1, 4, edge)
      both(10, 10, 1, 4, edge)
    }
    if (frames === 4) {
      both(5, 10, 6, 3, dark)
      both(7, 11, 1, 1, cream)
    }
  }
  const colors = new Map<string, string>()
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24;) {
      const f = map[y][x]
      let z = x + 1
      while (z < 24 && map[y][z] === f) z++
      if (f) colors.set(f, (colors.get(f) || '') + 'M' + x + ' ' + y + 'H' + z + 'v1H' + x + 'Z')
      x = z
    }
  return (
    rect(0, 0, 96, 96, pixColors.back[l.back]) +
    '<g transform="scale(4)" shape-rendering="crispEdges">' +
    [...colors].map(([c, d]) => fill(d, c)).join('') +
    '</g>'
  )
}

export function variant(look: Look, style: Exclude<Style, 'a'>) {
  return style === 'b' ? inkFace(look) : style === 'c' ? graphic(look) : pixel(look)
}
