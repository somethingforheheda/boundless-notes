import { inkColors, cutColors, pixColors, variant } from './portrait-variants'

export const styles = { a: '柔和扁平', b: '黑白线稿', c: '几何拼色', d: '复古像素' } as const
export type Style = keyof typeof styles
export const styleKeys = Object.keys(styles) as Style[]
// Stable v1 recipe. Keep the order and sizes in sync with team/portraits.py.
// All drawing data is built in. Recipes contain indices only, never SVG or URLs.
export const parts = [
  ['face', '脸型', ['圆脸', '鹅蛋脸', '宽下巴', '尖下巴']],
  ['skin', '肤色', ['象牙', '蜜桃', '金棕', '暖棕', '深棕', '可可']],
  [
    'hair',
    '发型',
    [
      '短碎发',
      '侧分',
      '法式短发',
      '卷发',
      '丸子头',
      '顺直长发',
      '双丸子',
      '寸头',
      '卷短发',
      '偏分波浪',
      '针织帽',
      '光头',
    ],
  ],
  ['color', '发色', ['乌黑', '栗棕', '红棕', '蜂蜜', '蓝黑', '梅紫', '墨绿', '银灰']],
  ['eyes', '眼睛', ['自然', '弯弯', '眨眼', '沉静']],
  ['frames', '眼镜', ['无', '圆框', '方框', '金边', '墨镜']],
  ['mouth', '表情', ['微笑', '开怀', '浅笑', '平静', '惊喜']],
  ['detail', '装饰', ['无', '雀斑', '耳钉', '络腮胡', '小胡子', '腮红']],
  ['shirt', '穿搭', ['圆领', '衬衫', '连帽衫', '背带裤', '高领']],
  ['fabric', '衣服颜色', ['靛蓝', '珊瑚', '松绿', '芥黄', '薰衣草', '墨色', '湖蓝', '米白', '玫红']],
  [
    'back',
    '背景',
    ['杏仁', '薄荷', '雾蓝', '淡紫', '杏黄', '樱粉', '浅青', '陶土', '鼠尾草', '天空', '砂岩', '藤紫'],
  ],
] as const

export type Part = (typeof parts)[number][0]
export type Look = Record<Part, number>
export const swatches = {
  skin: ['#ffe0be', '#f8bd91', '#e7a26b', '#be764c', '#995338', '#713b2d'],
  color: ['#282630', '#533531', '#a14e34', '#e4a64c', '#364364', '#733957', '#265558', '#a5a2a5'],
  fabric: ['#535fc4', '#da6052', '#338570', '#dfa23c', '#9375ca', '#373847', '#3988b0', '#f9f1db', '#c84b78'],
  back: [
    '#f6dfba',
    '#bfe4d6',
    '#cbddf1',
    '#e0d8f6',
    '#f9d58d',
    '#f7cbd3',
    '#bde4e9',
    '#edbaa3',
    '#d4e2b7',
    '#aaceea',
    '#e4dcd3',
    '#c8c2ed',
  ],
}
export const portraitCount = 64
export const palettes = { a: swatches, b: inkColors, c: cutColors, d: pixColors }
export function encodeLook(look: Look, style: Style = 'a', flipped = false) {
  if (!Object.hasOwn(styles, style)) throw Error('无效的头像风格')
  return (
    style +
    '1:' +
    parts
      .map(([key, , options]) => {
        const index = look[key]
        if (!Number.isInteger(index) || index < 0 || index >= options.length) throw Error('无效的头像部件')
        return index.toString(16)
      })
      .join('') +
    (flipped ? '1' : '0')
  )
}

export function decodeLook(code: string): Look | null {
  if (!/^[a-d]1:[0-9a-f]{11}[01]$/.test(code)) return null
  const result = {} as Look
  for (let i = 0; i < parts.length; i++) {
    const [key, , names] = parts[i]
    const index = parseInt(code[3 + i], 16)
    if (index >= names.length) return null
    result[key] = index
  }
  return result
}

// Small portraits are designed around the face, with a quiet background and a single accent.
const palette = [
  [4, 6],
  [6, 1],
  [0, 2],
  [2, 0],
  [3, 0],
  [1, 5],
  [7, 0],
  [0, 8],
  [5, 3],
  [9, 2],
  [2, 1],
  [11, 5],
  [10, 6],
  [6, 4],
  [5, 0],
  [9, 7],
  [8, 1],
  [1, 8],
  [11, 7],
  [7, 5],
  [0, 4],
  [4, 2],
  [8, 0],
  [3, 2],
]
export function preset(i: number): Look {
  const [back, fabric] = palette[(i * 7 + Math.floor(i / 8)) % palette.length]
  const hair = [0, 5, 3, 1, 6, 9, 7, 4, 2, 8, 10, 11][(i + Math.floor(i / 8) * 3) % 12]
  const frames = [0, 1, 0, 2, 0, 0, 3, 0, 4, 0, 0, 1, 0, 2, 0, 0][(i + Math.floor(i / 7) * 3) % 16]
  const mouth = [0, 0, 1, 2, 0, 1, 0, 2, 3, 0, 1, 4, 2, 0, 0][(7 * i + Math.floor(i / 3)) % 15]
  const detail = [0, 2, 1, 0, 5, 0, 3, 0, 1, 0, 4, 2, 0, 5, 0, 1, 0][(i * 3 + Math.floor(i / 4)) % 17]
  return {
    face: (i + Math.floor(i / 7)) % 4,
    skin: [1, 2, 4, 0, 3, 1, 5, 2, 0, 4, 3, 1, 2][(i + Math.floor(i / 5) * 2) % 13],
    hair,
    color: [0, 2, 1, 4, 0, 5, 0, 3, 4, 1, 6, 2, 0, 7, 1, 0, 3][(i + Math.floor(i / 6)) % 17],
    eyes:
      frames === 4
        ? 0
        : [0, 0, 1, 0, 2, 1, 0, 0, 3, 0, 0, 1, 0, 0, 1, 0, 0][(i * 7 + Math.floor(i / 5)) % 17],
    frames,
    mouth: detail === 4 ? 0 : mouth,
    detail,
    shirt: (i * 3 + Math.floor(i / 7)) % 5,
    fabric,
    back,
  }
}
// A curated palette and outfit provide a starting point for both people and guests.
export const presets = Object.fromEntries(
  styleKeys.map((style) => [
    style,
    Array.from({ length: portraitCount }, (_, i) => {
      const look = preset(i)
      if (style === 'b') {
        look.fabric = [5, 7, 5, 5, 7, 7, 5, 0][i % 8]
        look.color = [0, 0, 0, 0, 1, 0, 0, 0][i % 8]
        look.back = [0, 1, 10, 2, 10, 0, 0, 10][i % 8]
      }
      return encodeLook(look, style, style === 'c' && i % 2 === 1)
    }),
  ]),
) as Record<Style, string[]>
export function resolvePortrait(code: string) {
  // A visitor has a stable palette plus a separate appearance seed. Do not
  // send the session key or derive a face from an editable display name.
  if (!/^g[0-9a-f]{2}(?:[0-9a-f]{6})?$/.test(code)) return code
  const index = parseInt(code.slice(1, 3), 16)
  const style = styleKeys[Math.floor(index / portraitCount)]
  const base = presets[style][index % portraitCount]
  if (code.length === 3) return base
  const look = decodeLook(base)!
  let mix = parseInt(code.slice(3), 16)
  function pick(count: number) {
    const value = mix % count
    mix = Math.floor(mix / count)
    return value
  }
  look.face = pick(4)
  look.hair = pick(12)
  look.skin = pick(6)
  look.eyes = pick(4)
  look.frames = [0, 0, 0, 0, 1, 2, 3, 4][pick(8)]
  look.mouth = [0, 0, 1, 1, 2, 3, 4][pick(7)]
  look.detail = [0, 0, 0, 0, 1, 2, 3, 4, 5][pick(9)]
  if (look.frames === 4) look.eyes = 0
  if (look.detail === 4) look.mouth = 0
  return encodeLook(look, style, pick(2) === 1)
}

export function randomLook(except: string) {
  const indices = crypto.getRandomValues(new Uint32Array(parts.length))
  const next = {} as Look
  parts.forEach(([key, , names], idx) => {
    next[key] = indices[idx] % names.length
  })
  if (encodeLook(next) === except) next.back = (next.back + 1) % swatches.back.length
  return next
}

export function portraitDescription(look: Look) {
  return parts
    .filter(([key]) => ['hair', 'frames', 'mouth', 'shirt'].includes(key))
    .map(([key, , labels]) => (key === 'frames' && !look.frames ? '' : labels[look[key]]))
    .filter(Boolean)
    .join('、')
}

const faceShapes = [
  'M20 34C20 19 29 14 40 14S60 19 60 34V40C60 52 51 60 40 60S20 52 20 40Z',
  'M22 32C22 20 29 14 40 14S58 20 58 32V40C58 51 49 62 40 62S22 51 22 40Z',
  'M20 34C20 21 27 14 40 14S60 21 60 34L59 48Q58 59 46 59H34Q22 59 21 48Z',
  'M20 33C20 20 29 14 40 14S60 20 60 33Q60 47 54 52L46 59Q40 63 34 59L26 52Q20 47 20 33Z',
]
// Hair is split into layers so ears, glasses and accessories meet the temples.
const behind = [
  'M17 36Q12 9 40 10T62 38Z',
  'M17 36Q11 11 37 10Q64 5 63 37Z',
  'M14 48V29C14 1 66 1 66 29V48Q65 55 55 54H24Q14 55 14 48Z',
  'M16 43Q3 40 10 29Q4 17 18 15Q20 3 32 7Q39-2 49 7Q60 3 63 15Q76 17 70 29Q77 41 62 44Z',
  'M29 16C18 0 43-4 49 4Q55 9 49 16C64 20 65 32 59 40H19Q11 18 29 16',
  'M13 71Q17 57 15 34C11 0 69-4 65 35Q64 55 69 71Z',
  'M15 24C-2 18 14-2 26 10Q30 13 30 17Q40 13 51 17C53 1 75 6 70 21Q68 26 63 26L62 38H17Z',
  'M20 36C11 2 68 2 60 36Z',
  'M17 39Q10 33 15 26Q12 17 21 17Q22 7 31 10Q37 2 44 9Q55 4 58 16Q69 19 64 27Q69 35 61 40Z',
  'M11 54Q7 45 13 37Q9 24 18 19Q17 9 30 11Q43 1 54 12Q68 12 66 28Q75 36 68 43Q76 56 61 62Q59 72 47 65H32Q22 72 17 62Q9 64 11 54Z',
  'M18 38Q13 7 39 8Q66 9 62 39Z',
  '',
]
const fringe = [
  'M18 34Q11 30 15 21L11 18L23 17Q22 10 17 9Q30 4 39 9L45 4L48 9Q59 7 62 19L66 17L62 35L57 37Q57 25 50 23Q43 28 33 25L28 29L24 25L23 36Z',
  'M18 36C15 13 26 10 41 10S67 15 62 36L57 38Q57 26 50 19Q39 29 23 28L23 37Z',
  'M17 37V28C16 4 64 4 63 28V39L57 38L56 29L48 28L45 22L45 28Q33 30 24 28L22 38Z',
  'M15 36Q10 18 23 17Q27 4 44 12Q67 7 64 36L57 39Q59 32 54 28Q48 32 44 25Q35 32 31 25Q28 30 24 28L22 38Z',
  'M18 37Q13 12 39 11Q64 10 62 37L58 40L55 31Q44 24 40 18Q35 23 26 25L22 39Z',
  'M17 45Q12 10 40 10T62 38L59 38Q55 21 41 18Q36 26 26 27Q25 48 17 56Z',
  'M17 34Q12 10 40 11Q68 10 63 35L58 38Q56 27 52 26Q39 29 34 21Q34 26 26 29L23 38Z',
  'M20 36C14 6 66 6 60 36L57 35L55 24Q40 26 25 24L23 35Z',
  'M16 35Q14 15 37 13Q66 11 62 36L57 37L55 26Q48 24 44 20Q39 26 35 23Q26 30 23 26L22 37Z',
  'M17 36Q11 14 35 12Q61 4 64 31L58 39Q58 25 46 20Q41 32 24 30Q22 34 23 40Z',
  'M18 36L17 27H63L62 36L57 37L55 29H25L23 37Z',
  '',
]

function path(d: string, c: string, extra = '') {
  return d ? '<path fill="' + c + '" d="' + d + '" ' + extra + '/>' : ''
}
function line(d: string, c: string, w = 1.8) {
  return path(d, 'none', 'stroke="' + c + '" stroke-width="' + w + '"')
}
function dot(x: number, y: number, r: number, c: string) {
  return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '"/>'
}
function oval(x: number, y: number, rx: number, ry: number, c: string) {
  return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + c + '"/>'
}
const shade = '#261725'
const cream = '#fff8e8'
const translucent = (s: string, opacity: number) => '<g opacity="' + opacity + '">' + s + '</g>'

// The 80-unit grid stays legible at 20px in the editor and scales up in the builder.
function softPortrait(look: Look) {
  encodeLook(look)
  const { face, skin, hair, color, eyes, frames, mouth, detail, shirt, fabric, back } = look
  const flesh = swatches.skin[skin],
    hairInk = swatches.color[color]
  const dark = skin >= 4 ? '#231821' : shade,
    smile = skin >= 4 ? '#381820' : '#722d2a'
  const cloth = swatches.fabric[fabric],
    seam = [3, 7].includes(fabric) ? '#394450' : cream
  const backdrop = swatches.back[back]
  const neck =
    path('M34 49H46V59Q47 63 52 64Q40 80 28 64Q33 63 34 59Z', flesh) +
    translucent(path('M34 55L46 54V61Q39 66 34 61Z', '#772421'), 0.18)
  const clothes =
    path('M6 84Q9 62 33 61Q40 70 47 61Q70 62 74 84Z', cloth) +
    [
      line('M30 62Q40 76 50 62', seam, 2),
      path('M31 59L40 66L33 73L25 63Z M49 59L40 66L47 73L55 63Z', seam) + dot(40, 74, 1.6, seam),
      path('M29 62Q14 54 17 69L31 74H49L63 69Q67 54 51 62L40 69Z', cloth) +
        translucent(line('M21 63L40 71L59 63', shade, 2.1), 0.26) +
        line('M34 70L34 76M46 70V76', seam, 1.6),
      path('M28 62Q40 74 52 62L57 64L60 81H20L23 64Z', seam) +
        path('M21 66L27 63L29 71H51L53 63L59 66L58 81H22Z', cloth) +
        dot(26, 72, 1.4, seam) +
        dot(54, 72, 1.4, seam),
      path('M31 58Q40 62 49 58L51 68H29Z', cloth) + translucent(line('M31 65Q40 68 49 65', seam, 1.5), 0.65),
    ][shirt]
  const eye = (x: number, closed: boolean) => {
    if (closed) return line('M' + (x - 3) + ' 37q3-4.8 6 0', dark, 2.1)
    if (eyes === 3) return line('M' + (x - 2.6) + ' 36q3 1.4 5.2 0', dark, 2.1)
    return oval(x, 36, 1.85, 2.45, dark)
  }
  const lips = [
    line('M34 48Q40 54 46 48', smile, 2.1),
    path('M33 47Q40 48 47 47C47 56 33 56 33 47Z', smile) + path('M34 47.2Q40 48 46 47.2L45 50H35Z', cream),
    line('M36.5 49.5Q41 51.5 44.5 48.5', smile, 2.1),
    line('M37 50H43', smile, 2),
    oval(40, 50, 2.6, 3.1, smile),
  ][mouth]
  const rim = frames === 3 ? (skin > 2 ? '#ffe1a6' : '#986224') : dark
  const specs =
    frames === 4
      ? path(
          'M21 32Q29 30 38 33H42Q51 30 59 32L57 40Q53 45 46 42Q43 41 42 36H38Q36 46 26 42Q23 41 21 32Z',
          dark,
        ) + line('M26 37l3-3M46 37l3-3', cream, 1.2)
      : frames === 0
        ? ''
        : line('M22 34h2M38 35Q40 34 42 35M56 34h2', rim, 2) +
          (frames === 2
            ? line(
                'M25 31H36Q38 31 38 33V38Q38 42 34 42H28Q24 42 24 38V33Q24 31 25 31ZM44 31H54Q56 31 56 33V38Q56 42 52 42H46Q42 42 42 38V33Q42 31 44 31Z',
                rim,
                2,
              )
            : line(
                'M38 36a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0ZM55.6 36a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0Z',
                rim,
                frames === 3 ? 1.55 : 2,
              ))
  const cheeks = [
    '',
    translucent(
      [
        [26, 42],
        [29, 44],
        [31, 42],
        [49, 42],
        [51, 44],
        [54, 42],
      ]
        .map(([x, y]) => dot(x, y, 1, '#713c2c'))
        .join(''),
      0.77,
    ),
    dot(18.5, 45, 2.25, '#ffda70') + dot(61.5, 45, 2.25, '#ffda70'),
    path(
      'M20 36L25 43Q27 48 32 48C34 44 46 44 48 48Q53 48 55 43L60 36L59 47Q57 62 40 63Q23 62 21 47Z M32 49Q40 45 48 49Q44 56 40 54Q34 55 32 49Z',
      hairInk,
      'fill-rule="evenodd"',
    ),
    path('M40 45C34 43 34 49 29 48Q33 53 40 48Q47 53 51 48C46 49 46 43 40 45Z', hairInk),
    translucent(oval(28, 43, 4.4, 2.5, '#ed6c67') + oval(52, 43, 4.4, 2.5, '#ed6c67'), 0.5),
  ][detail]
  const hat =
    hair === 10
      ? path('M16 25C15-2 65-2 64 25Z', cloth) +
        path('M15 21Q40 16 65 21Q67 26 64 29Q40 25 16 29Q13 25 15 21Z', cloth) +
        translucent(line('M16 22Q40 17 64 22', shade, 2), 0.22) +
        path('M36 20H44V26H36Z', cream)
      : ''
  const ears =
    oval(21, 39, 6, 6.5, flesh) +
    oval(59, 39, 6, 6.5, flesh) +
    translucent(dot(19, 39, 2.9, smile) + dot(61, 39, 2.9, smile), 0.21)
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80" stroke-linecap="round" stroke-linejoin="round">' +
    '<defs><clipPath id="circle"><circle cx="40" cy="40" r="40"/></clipPath></defs><g clip-path="url(#circle)">' +
    dot(40, 40, 40, backdrop) +
    path(behind[hair], hairInk) +
    neck +
    clothes +
    ears +
    path(faceShapes[face], flesh) +
    path(fringe[hair], hairInk) +
    hat +
    line('M28 30q3.4-2 6.6-.5M45.4 29.5q3.4-1.5 6.6.5', dark, 1.7) +
    eye(31.7, eyes === 1) +
    eye(48.3, eyes === 1 || eyes === 2) +
    translucent(line('M40 38L38 43H41.5', smile, 1.6), 0.54) +
    cheeks +
    lips +
    specs +
    '</g></svg>'
  )
}

export function portraitSvg(look: Look, style: Style = 'a', flipped = false) {
  encodeLook(look, style, flipped)
  if (style === 'a') {
    const svg = softPortrait(look)
    return flipped
      ? svg.replace(
          '<g clip-path="url(#circle)">',
          '<g clip-path="url(#circle)" transform="translate(80 0) scale(-1 1)">',
        )
      : svg
  }
  const transform = flipped ? ' transform="translate(96 0) scale(-1 1)"' : ''
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96" stroke-linecap="round" stroke-linejoin="round"><defs><clipPath id="circle"><circle cx="48" cy="48" r="48"/></clipPath></defs><g clip-path="url(#circle)"' +
    transform +
    '>' +
    variant(look, style) +
    '</g></svg>'
  )
}

// A tiny volatile cache for people currently in the sidebar and live header.
// The picker bypasses it so browsing a library never retains a collection of art.
const imageUrls = new Map<string, string>()
export function portraitUrl(key: string, cache = true) {
  const code = resolvePortrait(key)
  const hit = imageUrls.get(code)
  if (hit) {
    if (cache) {
      imageUrls.delete(code)
      imageUrls.set(code, hit)
    }
    return hit
  }
  const look = decodeLook(code)
  if (!look) return ''
  const src =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(portraitSvg(look, code[0] as Style, code.endsWith('1')))
  if (cache) {
    if (imageUrls.size >= 16) imageUrls.delete(imageUrls.keys().next().value!)
    imageUrls.set(code, src)
  }
  return src
}
