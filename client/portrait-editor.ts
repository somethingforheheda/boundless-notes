import { S } from '../public/state.js'
import { h, div, span, btn, ib, icon, modal, modalHead, closeModal, grow, toast, fail } from '../public/ui.js'
import { send, type Person } from './net'
import { avatar } from './widgets'
import {
  type Part,
  type Look,
  type Style,
  parts,
  palettes,
  styleKeys,
  styles,
  preset,
  presets,
  encodeLook,
  decodeLook,
  portraitDescription,
  portraitUrl,
  randomLook,
} from './portraits'

type Crop = { image: HTMLImageElement; x: number; y: number; zoom: number }
const PHOTO_SIDE = 192
type View = 'library' | 'custom'
type Choice = 'character' | 'initial' | 'uploaded' | 'original'
type Draft = { look: Look; style: Style; flipped: boolean; choice: Choice }
const signature = (draft: Draft) => encodeLook(draft.look, draft.style, draft.flipped)
function paint(canvas: HTMLCanvasElement, crop: Crop) {
  const { image, zoom } = crop
  const width = image.naturalWidth,
    height = image.naturalHeight
  const side = Math.min(width, height) / zoom
  crop.x = Math.min(width - side / 2, Math.max(side / 2, crop.x))
  crop.y = Math.min(height - side / 2, Math.max(side / 2, crop.y))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('此设备无法处理照片，请选择内置头像')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PHOTO_SIDE, PHOTO_SIDE)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE)
}
function photoPixels(canvas: HTMLCanvasElement) {
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, PHOTO_SIDE, PHOTO_SIDE).data
  let out = ''
  for (let i = 0; i < pixels.length; i += 4)
    out += String.fromCharCode(pixels[i], pixels[i + 1], pixels[i + 2])
  return btoa(out)
}

function artImage(key: string, observer?: IntersectionObserver) {
  const el = h('img', {
    class: 'bl-look-image',
    alt: '',
    draggable: 'false',
    decoding: 'sync',
  }) as HTMLImageElement
  if (observer) {
    el.dataset.recipe = key
    observer.observe(el)
  } else el.src = portraitUrl(key, false)
  return el
}
function presetButton(
  label: string,
  active: boolean,
  run: () => void,
  child: HTMLElement | string,
  css = '',
) {
  return h(
    'button',
    {
      type: 'button',
      class: 'bl-look-option ' + css,
      'aria-label': label,
      'aria-pressed': String(active),
      onclick: run,
    },
    child,
  )
}

// Group navigation avoids traversing 64 thumbnails with Tab.
function gridFocus(grid: HTMLElement) {
  const cells = Array.from(grid.querySelectorAll<HTMLButtonElement>('button'))
  const selected = cells.find((b) => b.getAttribute('aria-pressed') === 'true') || cells[0]
  for (const entry of cells) entry.tabIndex = entry === selected ? 0 : -1
  grid.onkeydown = (e) => {
    const current = cells.indexOf(e.target as HTMLButtonElement)
    if (current < 0) return
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length
    const target = (
      {
        ArrowRight: current + 1,
        ArrowLeft: current - 1,
        ArrowUp: current - cols,
        ArrowDown: current + cols,
        Home: 0,
        End: cells.length - 1,
      } as Record<string, number>
    )[e.key]
    if (target === undefined) return
    e.preventDefault()
    if (!cells[target]) return
    cells[current].tabIndex = -1
    cells[target].tabIndex = 0
    cells[target].focus()
  }
}

type AgentPick = {
  initial: string
  title: string
  onSelect: (recipe: string) => void
}

export function openAgentPortraitEditor(
  initial: string,
  title: string,
  onSelect: (recipe: string) => void,
  back: () => void,
) {
  launchPortraitEditor(undefined, back, { initial, title, onSelect })
}

export function openPortraitEditor(user: Person, back: () => void) {
  if (S.team.public || S.team.info.user.id !== user.id) return
  launchPortraitEditor(user, back)
}

function launchPortraitEditor(user: Person | undefined, back: () => void, agentPick?: AgentPick) {
  const original = agentPick
    ? decodeLook(agentPick.initial)
      ? agentPick.initial
      : presets.a[0]
    : user?.portrait || ''
  const parsed = decodeLook(original)
  let state: Draft = {
    look: parsed || preset(0),
    style: parsed ? (original[0] as Style) : 'a',
    flipped: !!parsed && original.endsWith('1'),
    choice: agentPick
      ? 'character'
      : parsed
        ? 'character'
        : original.startsWith('photo:')
          ? 'original'
          : 'initial',
  }
  const before: Draft[] = [],
    after: Draft[] = []
  let view: View = parsed && !presets[state.style].includes(original) ? 'custom' : 'library'
  let part: Part = 'hair'
  let saving = false,
    version = 0,
    crop: Crop | undefined
  const art = div({ class: 'bl-look-art', 'aria-live': 'polite' })
  const styleBar = div({ class: 'bl-look-styles', role: 'group', 'aria-label': '头像风格' })
  const tabBar = div({ class: 'bl-look-tabs', role: 'group', 'aria-label': '选择头像方式' })
  const work = div('bl-look-work'),
    area = div('bl-look-choices')
  // Hold only the visible rows plus a small scroll buffer. Recipe strings are
  // the source of truth, no persistent thumbnails or external avatar service.
  const visible =
    typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const image = entry.target as HTMLImageElement
              if (!area.contains(image)) continue
              if (entry.isIntersecting) {
                if (!image.hasAttribute('src')) image.src = portraitUrl(image.dataset.recipe!, false)
              } else image.removeAttribute('src')
            }
          },
          { root: area, rootMargin: '65px 0px' },
        )
  const adjustments = div('bl-look-adjust')
  const hint = div('bl-look-hint')
  const faceTitle = div('bl-look-title', agentPick ? agentPick.title : user!.name)
  const canvas = h('canvas', {
    width: PHOTO_SIDE,
    height: PHOTO_SIDE,
    class: 'bl-crop',
    tabindex: '0',
    'aria-label': '拖动或用方向键调整照片位置',
  }) as HTMLCanvasElement
  const input = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp',
    hidden: true,
    'aria-label': '选择头像照片',
  }) as HTMLInputElement
  const change = (patch: Partial<Draft>, focus?: string) => {
    if (saving) return
    version++
    const next = { ...state, ...patch }
    if (patch.choice !== 'uploaded' && signature(next) === signature(state) && next.choice === state.choice)
      return
    before.push(state)
    if (before.length > 50) before.shift()
    after.length = 0
    state = next
    draw(focus)
  }
  const undo = ib('undo', '撤销头像调整', () => {
    if (!before.length || saving) return
    version++
    after.push(state)
    state = before.pop()!
    draw()
  })
  const redo = ib('redo', '重做头像调整', () => {
    if (!after.length || saving) return
    version++
    before.push(state)
    state = after.pop()!
    draw()
  })
  const reset = btn(
    'type',
    '姓名首字',
    () => change({ choice: 'initial' }),
    'btn small bl-look-letters',
    '恢复姓名首字',
    16,
  )
  const upload = btn(
    'upload',
    '上传照片',
    () => input.click(),
    'btn small bl-look-upload',
    '选择 JPG、PNG 或 WebP 图片',
    16,
  )
  const flip = ib('mirror', '水平翻转', () => change({ choice: 'character', flipped: !state.flipped }))
  const shuffle = btn(
    'shuffle',
    '随机搭配',
    () => {
      view = 'custom'
      change({ choice: 'character', look: randomLook(encodeLook(state.look)), flipped: Math.random() >= 0.5 })
    },
    'btn border bl-look-shuffle',
  )
  const save = btn(
    null,
    agentPick ? '使用此头像' : '保存头像',
    async () => {
      if (agentPick) {
        const key = signature(state)
        closeModal()
        agentPick.onSelect(key)
        return
      }
      if (saving || readKey() === original) return
      const key = readKey()
      saving = true
      save.disabled = true
      container.inert = true
      try {
        const reply = await send('portrait-save', {
          previous: original,
          portrait: key,
          ...(key === 'photo' ? { pixels: photoPixels(canvas) } : {}),
        })
        if (!S.team || S.team.info.user.id !== user!.id) return
        const portrait = reply.portrait
        S.team.info.user.portrait = portrait
        for (const p of S.team.info.people) if (p.id === user!.id) p.portrait = portrait
        S.team.signal()
        S.render('nav')
        if (container.isConnected) {
          closeModal()
          back()
        }
        toast('头像已保存')
      } catch (error) {
        fail(error)
      } finally {
        saving = false
        container.inert = false
        save.disabled = readKey() === original
      }
    },
    'btn primary',
  )
  function readKey() {
    if (state.choice === 'uploaded') return 'photo'
    if (state.choice === 'initial') return ''
    if (state.choice === 'original') return original
    return signature(state)
  }

  input.onchange = async () => {
    const file = input.files?.[0]
    input.value = ''
    if (!file || saving) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
      return toast('请选择 JPG、PNG 或 WebP 照片')
    const seq = ++version
    const src = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = src
      await image.decode()
      if (seq !== version || !container.isConnected || saving) return
      const x = image.naturalWidth / 2,
        y = image.naturalHeight / 2
      if (!x || !y) throw Error()
      crop = { image, x, y, zoom: 1 }
      paint(canvas, crop)
      // No original files, EXIF data or arbitrary SVG are kept.
      if (state.choice === 'uploaded')
        state = before.pop() || {
          ...state,
          choice: original.startsWith('photo:') ? 'original' : parsed ? 'character' : 'initial',
        }
      for (let i = before.length - 1; i >= 0; i--) if (before[i].choice === 'uploaded') before.splice(i, 1)
      change({ choice: 'uploaded' })
    } catch {
      toast('照片无法读取，请换一张再试')
    } finally {
      URL.revokeObjectURL(src)
    }
  }
  let drag: { x: number; y: number; startX: number; startY: number } | undefined
  canvas.onpointerdown = (e) => {
    if (!crop || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    drag = { x: crop.x, y: crop.y, startX: e.clientX, startY: e.clientY }
  }
  canvas.onpointermove = (e) => {
    if (!drag || !crop || !canvas.hasPointerCapture(e.pointerId)) return
    const k = Math.min(crop.image.naturalWidth, crop.image.naturalHeight) / crop.zoom / canvas.clientWidth
    crop.x = drag.x - (e.clientX - drag.startX) * k
    crop.y = drag.y - (e.clientY - drag.startY) * k
    paint(canvas, crop)
  }
  canvas.onlostpointercapture = () => {
    drag = undefined
  }
  canvas.onkeydown = (e) => {
    if (!crop) return
    const offset = (
      { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<
        string,
        number[]
      >
    )[e.key]
    if (!offset) return
    e.preventDefault()
    const step = Math.min(crop.image.naturalWidth, crop.image.naturalHeight) / crop.zoom / 40
    crop.x += offset[0] * step
    crop.y += offset[1] * step
    paint(canvas, crop)
  }
  function preview() {
    const key = readKey()
    const editing = state.choice === 'character'
    const photo = state.choice === 'uploaded' && crop
    if (photo) {
      art.replaceChildren(canvas)
      paint(canvas, photo)
      const zoom = h('input', {
        type: 'range',
        min: 1,
        max: 4,
        step: 0.05,
        value: photo.zoom,
        'aria-label': '缩放照片',
      })
      zoom.oninput = () => {
        photo.zoom = Number(zoom.value)
        paint(canvas, photo)
      }
      adjustments.replaceChildren(icon('minus', 14), zoom, icon('plus', 14))
    } else {
      const node = editing || agentPick ? artImage(key) : avatar({ ...user!, portrait: key })
      art.replaceChildren(node)
      adjustments.replaceChildren(shuffle, flip)
    }
    hint.textContent = photo
      ? '拖动照片调整位置'
      : editing
        ? portraitDescription(state.look)
        : state.choice === 'initial'
          ? '使用姓名首字'
          : '已上传的照片'
    undo.disabled = !before.length
    redo.disabled = !after.length
    flip.disabled = !editing
    reset.setAttribute('aria-pressed', String(state.choice === 'initial'))
    save.disabled = agentPick ? false : saving || key === original
    if (art.isConnected && art.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      art.getAnimations().forEach((a: Animation) => a.cancel())
      art.animate([{ transform: 'scale(.972)' }, { transform: 'scale(1)' }], {
        duration: 195,
        easing: 'cubic-bezier(.2,.75,.25,1)',
      })
    }
  }
  function draw(focus?: string) {
    const scroll = area.scrollTop
    preview()
    styleBar.replaceChildren(
      ...styleKeys.map((key) => {
        const control = presetButton(
          styles[key],
          state.style === key,
          () => {
            change({ style: key, choice: 'character' }, 'style-' + key)
          },
          span('', span({ class: 'bl-look-code', 'aria-hidden': 'true' }, key.toUpperCase()), styles[key]),
          'bl-look-style',
        )
        control.dataset.option = 'style-' + key
        return control
      }),
    )
    const switchTab = (next: View) => {
      view = next
      area.scrollTop = 0
      draw('tab-' + view)
    }
    tabBar.replaceChildren(
      ...(['library', 'custom'] as View[]).map((t) => {
        const control = presetButton(
          t === 'library' ? '推荐头像' : '自由搭配',
          view === t,
          () => switchTab(t),
          span('', t === 'library' ? '推荐头像' : '自由搭配'),
          'bl-look-tab',
        )
        control.dataset.option = 'tab-' + t
        return control
      }),
      grow(),
      undo,
      redo,
    )
    const code = readKey()
    if (view === 'library') {
      let gallery = area.querySelector('.bl-look-grid') as HTMLElement | null
      if (!gallery || gallery.dataset.style !== state.style) {
        visible?.disconnect()
        gallery = div({
          class: 'bl-look-grid',
          role: 'group',
          'aria-label': '推荐头像',
          dataset: { style: state.style },
        })
        gallery!.append(
          ...presets[state.style].map((value, i) => {
            const look = decodeLook(value)!
            const button = presetButton(
              styles[state.style] + ' ' + (i + 1) + ' · ' + portraitDescription(look),
              value === code,
              () => change({ look, choice: 'character', flipped: value.endsWith('1') }, 'preset-' + i),
              artImage(value, visible),
              'bl-look-thumb',
            )
            button.dataset.option = 'preset-' + i
            return button
          }),
        )
        area.replaceChildren(gallery!)
      } else {
        const list = presets[state.style]
        Array.from(gallery.children).forEach((btn, i) =>
          btn.setAttribute('aria-pressed', String(list[i] === code)),
        )
      }
      gridFocus(gallery!)
    } else {
      visible?.disconnect()
      const categories = div({ class: 'bl-look-parts', role: 'group', 'aria-label': '头像部件' })
      for (const [key, label] of parts) {
        const button = presetButton(
          label,
          key === part,
          () => {
            part = key
            area.scrollTop = 0
            draw('part-' + key)
          },
          span('', label),
          'bl-look-part',
        )
        button.dataset.option = 'part-' + key
        categories.append(button)
      }
      gridFocus(categories)
      const [, label, labels] = parts.find(([key]) => key === part)!
      const options = div({ class: 'bl-look-pieces', role: 'group', 'aria-label': label + '选项' })
      const palette = palettes[state.style]
      const colors = Object.hasOwn(palette, part) ? palette[part as keyof typeof palette] : null
      if (colors) options.classList.add('bl-look-swatches')
      labels.forEach((name, i) => {
        const look = { ...state.look, [part]: i }
        const piece = colors
          ? span({ class: 'bl-look-swatch', style: { '--swatch': colors[i] } })
          : artImage(encodeLook(look, state.style, state.flipped))
        const button = presetButton(
          label + ' · ' + name,
          state.choice === 'character' && state.look[part] === i,
          () => change({ choice: 'character', look }, 'piece-' + i),
          div('bl-look-part-inner', piece, span('truncate', name)),
          'bl-look-piece',
        )
        button.dataset.option = 'piece-' + i
        options.append(button)
      })
      gridFocus(options)
      const note =
        part === 'eyes' && state.look.frames === 4
          ? '摘下墨镜后可看到选择的眼睛'
          : part === 'color' && state.look.hair === 11
            ? '选择有头发的发型后可预览发色'
            : ''
      area.replaceChildren(categories, div('bl-look-section', label, note ? span('', note) : null), options)
    }
    area.scrollTop = scroll
    if (focus) {
      const node = container.querySelector('[data-option="' + focus + '"]')
      node?.focus({ preventScroll: true })
    }
  }
  const agentDefault = agentPick
    ? btn(
        'boundlessAI',
        '恢复默认头像',
        () => {
          closeModal()
          agentPick.onSelect('dawn')
        },
        'btn small border',
        '恢复默认无界 AI 头像',
        16,
      )
    : null
  const panel = div(
    'bl-look-panel',
    art,
    faceTitle,
    hint,
    adjustments,
    ...(agentPick ? [div('bl-look-imports', agentDefault)] : [div('bl-look-imports', upload, reset), input]),
  )
  work.append(styleBar, tabBar, area)
  const container = div('bl-look-container', panel, work)
  const cancel = btn(
    null,
    '取消',
    () => {
      if (!saving) {
        closeModal()
        back()
      }
    },
    'btn border',
  )
  const dialogTitle = agentPick ? '自定义代理头像' : '设置头像'
  const foot = div(
    'modal-foot',
    span('bl-look-footnote', agentPick ? '选好后点击使用，回到代理设置保存' : '只在保存时更新头像'),
    grow(),
    cancel,
    save,
  )
  draw()
  modal([modalHead(dialogTitle), container, foot], {
    width: 762,
    cls: 'bl-portrait-dialog',
    title: dialogTitle,
    focus: false,
    close: () => {
      visible?.disconnect()
      version++
    },
  })
}
