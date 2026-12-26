// Optional local bridge. No paths, rules, shell syntax or executable names come from the browser.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { targets } from './targets.ts'

const engineVersion = process.env.VICUGNA_PROOF_VERSION || '0.2.0.dev4'
const windows = process.platform === 'win32'
// Windows virtual environments provide python.exe, not python3.exe.
const configured = process.env.VICUGNA_PROOF_PYTHON
if (configured !== undefined && !isAbsolute(configured))
  throw new Error('VICUGNA_PROOF_PYTHON は Python 実行ファイルの絶対パスを指定してください。')
const python = configured ?? (windows ? 'python.exe' : 'python3')
const flags = ['-I', '-B', '-X', 'utf8']

const rule = { code: 'DOC001', kind: 'missing-marker', literal: '【要記入】' }
const hash = (data) => createHash('sha256').update(data).digest('hex')
export function checkRequest(requestId, text) {
  // Both records have their keys in canonical order as specified by contracts 1.0.0.
  const inputs = [{ documentId: 'draft', format: 'markdown', sourceSha256: hash(text), text }]
  const rules = [rule]
  return {
    contractVersion: '1.0.0',
    requestId,
    inputs,
    rules,
    inputSetSha256: hash(JSON.stringify(inputs)),
    rulesSha256: hash(JSON.stringify(rules)),
  }
}

const nonempty = (value) => typeof value === 'string' && value.trim().length > 0
const only = (value, allowed) =>
  value && typeof value === 'object' && Object.keys(value).every((k) => allowed.includes(k))

export function checkResult(request, result, code, expectedVersion) {
  // Strict subset for a single inline document and one marker rule.
  const identity = ['contractVersion', 'requestId', 'inputSetSha256', 'rulesSha256']
  if (
    !only(result, [...identity, 'engineVersion', 'status', 'checkedCount', 'findings', 'unverified']) ||
    identity.some((key) => result[key] !== request[key]) ||
    !nonempty(result.engineVersion) ||
    (expectedVersion && result.engineVersion !== expectedVersion) ||
    result.checkedCount !== 1 ||
    !Array.isArray(result.findings) ||
    !Array.isArray(result.unverified) ||
    result.unverified.length !== 0
  )
    return null
  const { text, documentId } = request.inputs[0]
  const marker = Buffer.from(rule.literal)
  const bytes = Buffer.from(text)
  let cursor = 0,
    line = 1
  const lines = []
  for (const item of result.findings) {
    const start = bytes.indexOf(marker, cursor)
    if (
      start < 0 ||
      !only(item, ['documentId', 'code', 'message', 'location']) ||
      item.documentId !== documentId ||
      item.code !== rule.code ||
      !nonempty(item.message) ||
      !only(item.location, ['kind', 'startByte', 'endByte']) ||
      item.location.kind !== 'utf8-range' ||
      item.location.startByte !== start ||
      item.location.endByte !== start + marker.length
    )
      return null
    line +=
      bytes
        .subarray(cursor, start)
        .toString('utf8')
        .split(/\r\n|\r|\n/).length - 1
    lines.push(line)
    cursor = start + marker.length
  }
  if (
    bytes.indexOf(marker, cursor) !== -1 ||
    (lines.length ? code !== 1 || result.status !== 'findings' : code !== 0 || result.status !== 'clean')
  )
    return null
  return { requestId: request.requestId, engineVersion: result.engineVersion, lines }
}

function execute(request) {
  return new Promise((resolve) => {
    const child = execFile(
      configured ?? 'vicugna-proof',
      configured ? [...flags, '-m', 'vicugna_proof', 'check', '--stdin'] : ['check', '--stdin'],
      { timeout: 8000, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL', windowsHide: true },
      (error, stdout) => {
        const code = error?.code ?? 0
        if (error?.killed || ![0, 1].includes(code)) return resolve(null)
        try {
          resolve(checkResult(request, JSON.parse(stdout), code, engineVersion))
        } catch {
          resolve(null)
        }
      },
    )
    child.stdin.on('error', () => resolve(null))
    child.stdin.end(JSON.stringify(request))
  })
}

// Never use a client-supplied filename. Only this private snapshot is granted to Proof.
async function inspectOutput(requestId, text, format, bytes) {
  const rows = targets(text)
  if (!rows.length) return null
  const folder = await mkdtemp(join(await realpath(tmpdir()), 'vicugna-check-'))
  try {
    const path = join(folder, 'output.' + format)
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    const script = fileURLToPath(new URL('./field_check.py', import.meta.url))
    return await new Promise((resolve) => {
      const child = execFile(
        python,
        [...flags, script, path],
        { timeout: windows ? 24000 : 12000, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL', windowsHide: true },
        (error, stdout) => {
          if (error) return resolve(null)
          try {
            resolve(JSON.parse(stdout))
          } catch {
            resolve(null)
          }
        },
      )
      child.stdin.on('error', () => resolve(null))
      child.stdin.end(JSON.stringify({ requestId, text, rows, format, engineVersion }))
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

let running = false
export async function serveProof(req, res, port) {
  const host = '127.0.0.1:' + port
  const id = req.headers['x-vicugna-request']
  const fail = (code) => res.writeHead(code).end()
  if (
    req.socket.remoteAddress !== '127.0.0.1' ||
    req.headers.host !== host ||
    req.headers.origin !== 'http://' + host ||
    req.method !== 'POST' ||
    typeof id !== 'string' ||
    !/^[0-9a-f-]{36}$/.test(id)
  )
    return fail(403)
  if (running) return fail(429)
  const size = Number(req.headers['content-length'])
  const fields = req.url === '/proof/fields'
  const format = req.headers['x-vicugna-format']
  const draftSize = fields ? Number(req.headers['x-vicugna-draft-bytes']) : size
  if (
    !Number.isSafeInteger(size) ||
    !Number.isSafeInteger(draftSize) ||
    draftSize <= 0 ||
    draftSize > 1024 * 1024
  )
    return fail(413)
  if (
    fields &&
    (!['html', 'docx', 'pdf'].includes(format) || size <= draftSize || size - draftSize > 8 * 1024 * 1024)
  )
    return fail(400)
  const chunks = []
  try {
    for await (const chunk of req) chunks.push(chunk)
    if (running) return fail(429)
    const body = Buffer.concat(chunks)
    if (body.length !== size) return fail(400)
    const text = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(
      body.subarray(0, draftSize),
    )
    running = true
    try {
      const result = fields
        ? await inspectOutput(id, text, format, body.subarray(draftSize))
        : await execute(checkRequest(id, text))
      if (!result) return fail(503)
      res
        .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(result))
    } finally {
      running = false
    }
  } catch {
    if (!res.headersSent) fail(400)
  }
}
