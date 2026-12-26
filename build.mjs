import { serveProof } from './apps/studio/proof.mjs'
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'

const output = 'dist/vicugna-studio.html'
if (process.argv.includes('--serve')) {
  const port = Number(process.env.PORT || 4173)
  createServer(async (req, res) => {
    if (req.url === '/proof' || req.url === '/proof/fields') return serveProof(req, res, port)
    if (!['/', '/index.html'].includes(req.url)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    const page = await readFile(output, 'utf8')
    res.end(
      req.headers.host === '127.0.0.1:' + port
        ? page.replace("default-src 'none';", "default-src 'none'; connect-src 'self';")
        : page,
    )
  }).listen(port, process.env.HOST || '127.0.0.1', () => console.log('Studio listening on port', port))
} else {
  const bundle = await build({
    entryPoints: ['apps/studio/main.tsx'],
    target: 'es2022',
    bundle: true,
    write: false,
    minify: true,
    legalComments: 'inline',
    loader: { '.svg': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const code = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')
  const hash = createHash('sha256').update(code).digest('base64')
  const css = await readFile('apps/studio/studio.css', 'utf8')
  const license = await Promise.all(
    ['react', 'react-dom', 'scheduler', 'lucide-react', 'fflate'].map(
      async (pkg) => pkg + '\n' + (await readFile('node_modules/' + pkg + '/LICENSE', 'utf8')),
    ),
  )
  await mkdir('dist', { recursive: true })
  await writeFile(
    output,
    `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Vicugna Document Studio</title><link rel="icon" href="data:,">
<style>${css}</style></head><body><div id="root"></div><script>${code}</script></body></html>
<!-- ${license.join('\n').replaceAll('--', '—')} -->`,
  )
}
