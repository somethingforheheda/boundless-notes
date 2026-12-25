import { div, h, btn, closeModal, grow, ib, icon, pickFiles, sizeText, span, stop, toast } from '../public/ui.js'
import { box, quiet, sub } from './widgets'
import { base, headers, receive } from './net'

const supported = '.md,.txt,.csv,.json,.pdf,.docx,.png,.jpg,.jpeg,.gif,.webp'
const isImage = (file: File) => /^image\/(jpeg|png|webp|gif)$/.test(file.type)
type Attachment = {
  file: File
  abort: AbortController
  pending: boolean
  error?: string
  text?: string
  image?: string
}

async function extract(file: File, signal: AbortSignal) {
  if (!file.size) throw Error('文件为空')
  if (isImage(file)) {
    if (file.size > 4400000) throw Error('图片超过 4.4 MB，请压缩后再试')
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(Error('图片读取失败'))
      reader.onabort = () => reject(new DOMException('已取消', 'AbortError'))
      signal.addEventListener('abort', () => reader.abort(), { once: true })
      reader.readAsDataURL(file)
    })
    return { image }
  }
  if (/\.(pdf|docx)$/i.test(file.name)) {
    if (file.size > 15 << 20) throw Error('文档超过 15 MB，请拆分后再试')
    const res = await receive(
      await fetch(base + '/api/extract', {
        method: 'POST',
        signal,
        headers: {
          ...headers(),
          'Content-Type': 'application/octet-stream',
          'X-Document-Type': /\.pdf$/i.test(file.name) ? 'pdf' : 'docx',
        },
        body: file,
      }),
    )
    return { text: String((await res.json()).text) }
  }
  if (!/\.(md|txt|csv|json)$/i.test(file.name)) throw Error('支持 PDF、Word、图片和文本文件')
  if (file.size > 600000) throw Error('文本过长，请分段添加')
  const text = await file.text()
  if (!text.trim() || text.includes('\0')) throw Error('未找到可读的文本')
  return { text }
}

export function attachFiles(pane: HTMLElement, ask: HTMLElement, busy: () => boolean, changed: () => void) {
  const tray = div('bl-files')
  const overlay = div(
    'bl-drop-target',
    icon('clip', 26),
    h('strong', '', '添加到这次对话'),
    span('', '松开后可预览，发送时再交给模型'),
  )
  pane.append(overlay)
  let entries: Attachment[] = []
  let queue = Promise.resolve()
  let closed = false
  function remove(item: Attachment) {
    item.abort.abort()
    entries = entries.filter((x) => x !== item)
    draw()
  }
  function read(entry: Attachment) {
    entry.abort.abort()
    entry.abort = new AbortController()
    entry.pending = true
    entry.error = ''
    queue = queue.then(async () => {
      if (closed || !entries.includes(entry)) return
      try {
        const result = await extract(entry.file, entry.abort.signal)
        if (!entries.includes(entry)) return
        Object.assign(entry, result)
      } catch (error) {
        if (!entries.includes(entry)) return
        entry.error = error instanceof Error ? error.message : '无法添加文件'
      }
      entry.pending = false
      draw()
    })
  }
  function preview(item: Attachment) {
    if (closed || item.pending || item.error) return
    const body = item.image
      ? h('img', { class: 'bl-file-picture', src: item.image, alt: item.file.name })
      : div('bl-file-extract', item.text)
    box(
      item.file.name,
      [sub(item.image ? '发送时会附带此图片' : '发送时会附带下方提取的文字，不包含文档中的图片'), body],
      [
        quiet(
          '移除附件',
          () => {
            closeModal()
            if (!busy()) remove(item)
          },
          'trash',
        ),
        grow(),
        quiet('完成', closeModal),
      ],
      610,
    )
  }
  function draw() {
    if (closed) return
    tray.replaceChildren(
      ...entries.map((item) => {
        const file = item.file
        const status =
          item.error ||
          (item.pending ? '正在读取…' : sizeText(file.size) + (item.text ? ' · ' + item.text.length + ' 字' : ''))
        const view = btn(
          null,
          [
            item.image ? h('img', { src: item.image, alt: '' }) : icon('page', 20),
            div('bl-file-meta', span('truncate', file.name), span('truncate', status)),
          ],
          () => preview(item),
          'bl-file-open',
          '预览 ' + file.name,
        )
        view.disabled = !!item.error || item.pending
        const fileCard = div(
          'bl-file' + (item.error ? ' failed' : item.pending ? ' reading' : ''),
          view,
          item.error &&
            ib(
              'refresh',
              '重试 ' + file.name,
              () => {
                read(item)
                draw()
              },
              'tiny',
              15,
            ),
          ib('x', '移除 ' + file.name, () => remove(item), 'tiny', 15),
        )
        fileCard.title = file.name + ' · ' + status
        return fileCard
      }),
    )
    changed()
  }
  function add(files: File[]) {
    if (closed || !files.length) return
    if (busy()) return toast('请等待这次回答结束')
    for (const file of files) {
      if (isImage(file) && entries.filter((x) => isImage(x.file)).length >= 4) {
        toast('每次最多添加 4 张图片')
        continue
      }
      if (
        entries.some(
          (x) =>
            x.file.name === file.name && x.file.size === file.size && x.file.lastModified === file.lastModified,
        )
      )
        continue
      const item = { file, abort: new AbortController(), pending: true }
      entries.push(item)
      read(item)
    }
    draw()
    ask.focus({ preventScroll: true })
  }
  function clear() {
    entries.forEach((x) => x.abort.abort())
    entries = []
    draw()
  }
  function problem() {
    if (entries.some((x) => x.pending)) return '请等待文件读取完成'
    if (entries.some((x) => x.error)) return '请重试或移除未能读取的文件'
    if (entries.reduce((n, x) => n + (x.text?.length || 0), 0) > 180000)
      return '文件文字合计超过 18 万字，请移除部分附件'
    return ''
  }
  function dragOver(e: DragEvent) {
    if (!e.dataTransfer?.types.includes('Files')) return
    stop(e)
    e.dataTransfer.dropEffect = busy() ? 'none' : 'copy'
    pane.classList.toggle('bl-dropping', !busy())
  }
  pane.addEventListener('dragenter', dragOver)
  pane.addEventListener('dragover', dragOver)
  pane.addEventListener('dragleave', (e) => {
    if (!(e.relatedTarget instanceof Node && pane.contains(e.relatedTarget))) pane.classList.remove('bl-dropping')
  })
  pane.addEventListener('drop', (e) => {
    pane.classList.remove('bl-dropping')
    if (!e.dataTransfer?.types.includes('Files')) return
    stop(e)
    add(Array.from(e.dataTransfer.files))
  })
  pane.addEventListener('paste', (e) => {
    if (!e.clipboardData?.files.length) return
    stop(e)
    add(Array.from(e.clipboardData.files))
  })
  pane.addEventListener(
    'bl:closing',
    () => {
      closed = true
      clear()
    },
    { once: true },
  )
  return {
    tray,
    snapshot() {
      // A request owns this batch even after its composer has been cleared.
      const batch = entries.slice()
      return {
        names: batch.map((x) => x.file.name),
        text: batch.filter((x) => x.text).map((x) => '文件 ' + x.file.name + '\n' + x.text),
        images: batch.flatMap((x) => (x.image ? [x.image] : [])),
        detach() {
          if (!batch.length) return
          entries = entries.filter((x) => !batch.includes(x))
          draw()
        },
        restore() {
          if (closed || entries.length || !batch.length) return
          entries = batch.slice()
          draw()
        },
      }
    },
    problem,
    pick: async () => add(await pickFiles(supported, true)),
    names: () => entries.map((x) => x.file.name),
  }
}
