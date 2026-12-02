import { extractPayroll } from '../engines/payrollImport'

const limit = 12 * 1024 * 1024
export type AnalyzedPayroll = ReturnType<typeof extractPayroll> & { fingerprint: string; confidence: number | null }

async function workbookText(bytes: Uint8Array) {
  const { unzipSync, strFromU8 } = await import('fflate')
  let size = 0
  const entries = unzipSync(bytes, { filter: entry => {
    if (!/^xl\/(?:sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(entry.name)) return false
    size += entry.originalSize
    if (size > 6 * 1024 * 1024) throw new Error('표가 너무 큽니다. 급여가 있는 행만 별도 파일에 저장해 주세요.')
    return true
  } })
  const xml = (entry: Uint8Array) => {
    const text = strFromU8(entry)
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('지원하지 않는 문서 구조입니다.')
    const document = new DOMParser().parseFromString(text, 'application/xml')
    if (document.querySelector('parsererror')) throw new Error('엑셀 표를 읽을 수 없습니다.')
    return document
  }
  const shared = entries['xl/sharedStrings.xml'] ? [...xml(entries['xl/sharedStrings.xml']).querySelectorAll('si')]
    .map(item => [...item.querySelectorAll('t')].map(t => t.textContent ?? '').join('')) : []
  return Object.entries(entries).filter(([path]) => path.includes('/worksheets/')).flatMap(([, bytes]) => {
    const rows = [...xml(bytes).querySelectorAll('sheetData row')].slice(0, 2500).map(row =>
      new Map([...row.querySelectorAll('c')].slice(0, 100).map(cell => {
        const value = cell.querySelector('v')?.textContent ?? ''
        const column = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0] ?? ''
        const content = cell.getAttribute('t') === 's' ? shared[Number(value)] ?? ''
          : cell.getAttribute('t') === 'inlineStr' ? [...cell.querySelectorAll('is t')].map(item => item.textContent).join('') : value
        return [column, content]
      })))
    return rows.flatMap((row, index) => {
      const labelPairs = [...row].flatMap(([column, value]) => {
        const below = rows[index + 1]?.get(column)
        return value && below && /^(?:[−-]?\d[\d,.]*|20\d{2}[-./]\d{1,2}(?:[-./]\d{1,2})?)$/.test(below)
          && [...row.values()].every(item => !/^\s*-?\d/.test(item)) ? [`${value}: ${below}`] : []
      })
      return [[...row.values()].join('\t'), ...labelPairs]
    })
  }).join('\n')
}

async function newOcr() {
  const [{ createWorker, OEM, PSM }, workerPath, corePath] = await Promise.all([
    import('tesseract.js'), import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-lstm.wasm.js?url'),
  ])
  const localUrl = (path: string) => {
    const url = new URL(path, location.href)
    if (url.origin !== location.origin) throw new Error('문서 분석 자료의 위치를 확인하세요.')
    return url.href
  }
  const safeFailure = new Error('브라우저에서 이미지 인식 자료를 읽지 못했습니다.')
  let rejectWorker!: (error: Error) => void
  const failure = new Promise<never>((_, reject) => { rejectWorker = reject })
  const timer = window.setTimeout(() => rejectWorker(safeFailure), 25_000)
  const startup = createWorker(['kor', 'eng'], OEM.LSTM_ONLY, {
    workerPath: localUrl(workerPath.default), corePath: localUrl(corePath.default), workerBlobURL: false, cacheMethod: 'none',
    langPath: localUrl('./ocr-v1/'), errorHandler: () => rejectWorker(safeFailure),
  })
  let worker
  try { worker = await Promise.race([startup, failure]) }
  catch (error) { void startup.then(worker => worker.terminate()).catch(() => {}); throw error }
  finally { window.clearTimeout(timer) }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' })
  return worker
}

export async function analyzePayrollDocuments(files: File[], onResult: (result: AnalyzedPayroll, index: number) => void,
  onError: (index: number) => void, signal: AbortSignal) {
  let ocr: ReturnType<typeof newOcr> | undefined
  async function recognize(canvas: HTMLCanvasElement) {
    signal.throwIfAborted()
    const worker = await (ocr ??= newOcr())
    signal.throwIfAborted()
    const { data } = await worker.recognize(canvas)
    return { text: data.text, confidence: data.confidence }
  }
  async function analyze(file: File): Promise<AnalyzedPayroll> {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!bytes.length || bytes.length > limit) throw new Error('파일 크기를 확인하세요.')
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    let confidence: number | null = null
    let text = ''
    const extension = file.name.split('.').at(-1)?.toLowerCase()
    if (extension === 'xlsx') text = await workbookText(bytes)
    else if (extension === 'pdf') {
      const [pdf, workerUrl] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
      pdf.GlobalWorkerOptions.workerSrc = workerUrl.default
      const task = pdf.getDocument({ data: bytes, useWasm: false, useWorkerFetch: false, isOffscreenCanvasSupported: false, enableXfa: false })
      try {
        const document = await task.promise
        if (document.numPages > 8) throw new Error('급여 서류만 남겨 8쪽 이하로 첨부해 주세요.')
        for (let number = 1; number <= document.numPages; number++) {
          signal.throwIfAborted()
          const page = await document.getPage(number)
          const content = await page.getTextContent()
          const lines = new Map<number, { x: number; text: string }[]>()
          for (const item of content.items) {
            if (!('str' in item)) continue
            const y = Math.round(item.transform[5] / 3) * 3
            const row = lines.get(y) ?? []
            row.push({ x: item.transform[4], text: item.str })
            lines.set(y, row)
          }
          const pageText = [...lines.entries()].sort(([a], [b]) => b - a).map(([, row]) =>
            row.sort((a, b) => a.x - b.x).map(item => item.text).join(' ')).join('\n')
          if (/[가-힣]{2}/.test(pageText) && /\d/.test(pageText)) text += `\n${pageText}`
          else {
            const natural = page.getViewport({ scale: 1 })
            const viewport = page.getViewport({ scale: Math.min(3, 2400 / Math.max(natural.width, natural.height)) })
            const canvas = window.document.createElement('canvas')
            canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height)
            try {
              await page.render({ canvas, viewport }).promise
              const result = await recognize(canvas)
              text += `\n${result.text}`
              confidence = Math.min(confidence ?? 100, result.confidence)
            } finally { canvas.width = 0; canvas.height = 0 }
          }
          page.cleanup()
        }
      } finally { await task.destroy() }
    } else if (extension === 'jpg' || extension === 'jpeg' || extension === 'png') {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(bitmap.width * scale); canvas.height = Math.ceil(bitmap.height * scale)
      try {
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        const result = await recognize(canvas)
        text = result.text; confidence = result.confidence
      } finally { bitmap.close(); canvas.width = 0; canvas.height = 0 }
    } else throw new Error('지원하는 파일 형식을 확인하세요.')
    return { ...extractPayroll(text), fingerprint, confidence }
  }
  const stop = () => { void ocr?.then(worker => worker.terminate()).catch(() => {}) }
  signal.addEventListener('abort', stop, { once: true })
  try {
    for (const [index, file] of files.entries()) {
      if (signal.aborted) break
      try {
        if (file.size > limit) throw new Error('파일 크기를 확인하세요.')
        const result = await analyze(file)
        if (!signal.aborted) onResult(result, index)
      } catch {
        if (!signal.aborted) onError(index)
      }
    }
  } finally {
    signal.removeEventListener('abort', stop)
    await ocr?.then(worker => worker.terminate()).catch(() => {})
  }
}
