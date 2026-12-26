// Run explicitly with the Proof virtual environment on PATH. No mocked responses.
import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
async function open(page: Page, text: string) {
  await page.goto('/')
  await click(page, '原稿を開く')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: '研修会.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  await expect(page.locator('h1')).toContainText('研修会')
}
test('実 CLI で未記入印の位置と修正後の再検査を確認', async ({ page }) => {
  await open(page, '# 研修会 🎫\r\n担当者は【要記入】です。')
  await click(page, 'Proof で検査')
  await click(page, '下書きを検査')
  await click(page, '原文の 2 行目を確認')
  await expect(page.locator('.source .current')).toContainText('【要記入】')
  await click(page, '値を編集')
  await page.getByLabel('変更後の値').fill('担当者が決まりました。')
  await click(page, '下書きに反映')
  await click(page, 'Proof で検査')
  await click(page, '下書きを検査')
  await expect(page.getByRole('dialog')).toContainText('指定の未記入印はありません。')
})

test('S02 で反映した Word を実 CLI で照合し、行順・重複・結合セルを区別する', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await open(page, fixture.before)
  await page.locator('tbody tr').first().locator('button').last().click()
  await click(page, '値を編集')
  await page.getByLabel('変更後の値').fill(fixture.edit.replacement)
  await expect(page.locator('.live-diff ins')).toHaveText('2')
  await click(page, '下書きに反映')
  await click(page, '書き出し')
  await click(page, 'Word')
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  const path = await (await pending).path()
  const original = readFileSync(path)
  const archive = unzipSync(original)
  const key = 'word/document.xml'
  const xml = strFromU8(archive[key])
  const [, first, second] = xml.match(/<w:tr>.*?<\/w:tr>/gs)!
  expect(first).toContain('EVT-07')
  expect(first).toContain(fixture.edit.replacement)
  expect(second).toContain('EVT-08')
  await click(page, 'Proof で検査')
  const rows = page.locator('.proof-row')
  const seven = rows.filter({ hasText: 'EVT-07' })
  const eight = rows.filter({ hasText: 'EVT-08' })
  const compare = async (content: string) => {
    const buffer = Buffer.from(zipSync({ ...archive, [key]: strToU8(content) }))
    await page.locator('dialog input[type=file]').setInputFiles({
      name: '研修会.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer,
    })
    await expect(rows).toHaveCount(0)
    await click(page, '選んだファイルを照合')
    await expect(rows).toHaveCount(2)
  }
  await compare(xml.replace(first + second, second + first))
  await expect(seven.locator('strong')).toHaveText('EVT-07　一致')
  await expect(eight.locator('strong')).toHaveText('EVT-08　一致')
  await seven.locator('summary').click()
  await expect(seven).toContainText('表 1・3 行目・3 列目')
  await compare(xml.replace(first, first + first))
  await expect(seven.locator('strong')).toHaveText('EVT-07　未検証')
  await expect(seven).toContainText('候補が複数')
  await expect(eight.locator('strong')).toHaveText('EVT-08　一致')
  await compare(xml.replace('<w:tcPr>', '<w:tcPr><w:gridSpan w:val="2"/>'))
  await expect(rows.locator('strong')).toHaveText(['EVT-07　未検証', 'EVT-08　未検証'])
  await expect(seven).toContainText('結合セル')
  await page.keyboard.press('Escape')
  await expect(page.locator('.status')).toContainText('1 件')
  expect(readFileSync(path).equals(original)).toBe(true)
})

test('実 CLI で Word の版と根拠位置を確認。画像 PDF は未検証', async ({ page }) => {
  const repo = process.env.VICUGNA_PROOF_REPO
  if (!repo) throw Error('VICUGNA_PROOF_REPO に Proof のパスを指定してください。')
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await open(page, fixture.expected.after)
  await click(page, '書き出し')
  await click(page, 'Word')
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  const download = await pending
  const path = await download.path()
  const original = readFileSync(path)
  const archive = unzipSync(original)
  const key = 'word/document.xml'
  archive[key] = strToU8(strFromU8(archive[key]).replace('2027年4月12日', '2027年4月18日'))
  const edited = Buffer.from(zipSync(archive))
  await click(page, 'Proof で検査')
  const picker = page.locator('dialog input[type=file]')
  const rows = page.locator('.proof-row')
  const compare = async (buffer: Buffer) => {
    await picker.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer,
    })
    await expect(rows).toHaveCount(0)
    await click(page, '選んだファイルを照合')
    await expect(rows).toHaveCount(2)
  }
  await compare(original)
  await expect(rows.locator('strong')).toHaveText(['EVT-07　一致', 'EVT-08　一致'])
  const history = page.locator('.export-version')
  await expect(history).toContainText('直前の書き出しと同じ内容')
  await history.locator('summary').click()
  await expect(history.locator('code')).toHaveText([
    fixture.expected.afterSha256, createHash('sha256').update(original).digest('hex'),
  ])
  const version = await page.locator('.proof-results p').first().innerText()
  await compare(edited)
  await expect(history).toContainText('同名ファイルと内容が異なります')
  await expect(rows.locator('strong')).toHaveText(['EVT-07　差異あり', 'EVT-08　一致'])
  const version2 = await page.locator('.proof-results p').first().innerText()
  expect(version.split('\n')[0]).not.toBe(version2.split('\n')[0])
  await expect(rows.first()).toContainText('2027年4月12日')
  await rows.first().locator('summary').click()
  await expect(rows.first().locator('mark')).toHaveText('2027年4月18日')
  await expect(rows.first()).toContainText('表 1・2 行目・3 列目')
  await expect(rows.last()).toContainText('2027年4月10日')
  await click(page, '原文の 7 行目を確認')
  await expect(page.locator('.source .current')).toContainText('2027年4月12日')
  await click(page, 'Proof で検査')
  await picker.setInputFiles(join(repo, '00_input/reference/document-check/fixtures/scan.pdf'))
  await click(page, '選んだファイルを照合')
  await expect(rows.locator('strong')).toHaveText(['EVT-07　未検証', 'EVT-08　未検証'])
  await expect(history).toHaveCount(0)
  await expect(rows.first()).toContainText('画像')
  await page.keyboard.press('Escape')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  expect(readFileSync(path).equals(original)).toBe(true)
})

const layouts = ['一覧表', '行ごとに縦並び'] as const
const formats = { html: 'HTML', docx: 'Word', pdf: '印刷・PDF' } as const
type Format = keyof typeof formats

async function exportCopy(page: Page, text: string, format: Format, layout: string, omit?: string) {
  await open(page, text)
  await click(page, '書き出し')
  await click(page, formats[format])
  await page.getByRole('radio', { name: layout }).check()
  if (omit) await page.getByRole('checkbox', { name: omit, exact: true }).uncheck()
  if (format === 'pdf') {
    // Let Chromium print the actual Studio page, including beforeprint and afterprint.
    await page.evaluate(() => {
      window.print = () => document.body.setAttribute('data-print-request', 'ready')
    })
    await click(page, '印刷画面を開く')
    await expect(page.locator('body')).toHaveAttribute('data-print-request', 'ready')
    return page.pdf({ format: 'A4', tagged: true })
  }
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  return readFileSync(await (await pending).path())
}

async function compareFile(page: Page, format: Format, buffer: Buffer, count = 2) {
  await page.locator('dialog input[type=file]').setInputFiles({
    name: '研修会.' + format,
    mimeType: 'application/octet-stream',
    buffer,
  })
  await expect(page.locator('dialog input[type=file]')).toHaveValue('')
  await expect(page.locator('.proof-row')).toHaveCount(0)
  await click(page, '選んだファイルを照合')
  await expect(page.locator('.proof-row')).toHaveCount(count, { timeout: 27000 })
}

test('S05 選択した列だけを3形式に出力し、実 CLI で両行の期限を照合する', async ({ page }) => {
  test.setTimeout(80000)
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  for (const format of ['html', 'docx', 'pdf'] as const) {
    const copy = await exportCopy(page, fixture.expected.after, format, '一覧表', '会場')
    const extract = process.env.VICUGNA_PDFTOTEXT
    if (format !== 'pdf' || extract) {
      const body = format === 'html' ? copy.toString('utf8')
        : format === 'docx' ? Object.values(unzipSync(copy)).map((part) => strFromU8(part)).join('')
        : execFileSync(extract!, ['-enc', 'UTF-8', '-layout', '-', '-'], {
            input: copy, encoding: 'utf8', timeout: 10000,
          })
      expect(body).not.toMatch(/会場|ホール|研修室|staff-only|D-483/)
      expect(body).toContain('EVT-08')
    }
    await click(page, 'Proof で検査')
    await compareFile(page, format, copy)
    await expect(page.locator('.proof-row strong')).toHaveText(['EVT-07　一致', 'EVT-08　一致'])
    if (format !== 'pdf') {
      await page.locator('.export-version summary').click()
      await expect(page.locator('.export-version')).toContainText('除外した列　会場')
      await expect(page.locator('.proof-row').first()).toContainText('表 1・2 行目・2 列目')
    }
  }
})

for (const format of ['html', 'docx', 'pdf'] as const) {
  for (const layout of layouts) {
    test(`S06 ${formats[format]}・${layout} の同一版と変更版を実 CLI で照合する`, async ({ page }) => {
      test.setTimeout(80000)
      const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
      const changed = await exportCopy(page, fixture.external, format, layout)
      const same = await exportCopy(page, fixture.expected.after, format, layout)
      await click(page, 'Proof で検査')
      const rows = page.locator('.proof-row')
      await compareFile(page, format, same)
      await expect(rows.locator('strong')).toHaveText(['EVT-07　一致', 'EVT-08　一致'])
      const version = await page.locator('.proof-results p').first().innerText()
      await compareFile(page, format, changed)
      await expect(rows.locator('strong')).toHaveText(['EVT-07　差異あり', 'EVT-08　一致'])
      await expect(page.locator('.proof-results p').first()).not.toHaveText(version)
      await expect(rows.first()).toContainText('2027年4月12日')
      await expect(rows.last()).toContainText('2027年4月10日')
      await rows.first().locator('summary').click()
      const table = layout === '一覧表'
      const position = format === 'pdf'
        ? `1 ページ・${table ? 3 : 4} 行目`
        : table ? '表 1・2 行目・3 列目' : '第 4 段落'
      await expect(rows.first().locator('.proof-cell')).toContainText(position)
      await expect(rows.first().locator('mark')).toHaveText('2027年4月18日')
      await click(page, '原文の 7 行目を確認')
      await expect(page.locator('.source .current')).toContainText('2027年4月12日')
      await expect(page.locator('.status')).toHaveText('原稿と一致')
    })
  }
}

test('S06 縦並びの重複 ID は候補を両方表示し、隠された値やスクリプトは未検証にする', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  const html = (await exportCopy(page, fixture.expected.after, 'html', layouts[1])).toString()
  await click(page, 'Proof で検査')
  const first = html.slice(html.indexOf('<h3>'), html.lastIndexOf('<h3>'))
  const duplicate = first.replace('2027年4月12日', '2027年4月18日')
  await compareFile(page, 'html', Buffer.from(html.replace(first, first + duplicate)))
  const rows = page.locator('.proof-row')
  await expect(rows.locator('strong')).toHaveText(['EVT-07　未検証', 'EVT-08　一致'])
  await rows.first().locator('summary').click()
  await expect(rows.first().locator('mark')).toHaveText(['2027年4月12日', '2027年4月18日'])
  for (const replacement of ['<p hidden>', '<script>alert(0)</script><p>']) {
    await compareFile(page, 'html', Buffer.from(html.replace('<p>登録期限', replacement + '登録期限')))
    await expect(rows.locator('strong')).toHaveText(['EVT-07　未検証', 'EVT-08　未検証'])
  }
})

// Reproduce Word's OOXML conventions on a Studio download. No Microsoft Word process is used here.
function resavedCopy(docx: Buffer, revision = false) {
  const parts = unzipSync(docx)
  const key = 'word/document.xml'
  const xml = strFromU8(parts[key])
    .replace(/<w:p>.*?<\/w:p>/gs, (para) =>
      para.includes('ID　EVT-')
        ? para.replace('<w:pPr>', '<w:pPr><w:pStyle w:val="Heading3"/>')
            .replace('<w:outlineLvl w:val="2"/>', '')
        : para,
    )
    .replace(/<w:r>.*?<\/w:r>/gs, (run) => {
      if (!run.includes('2027年4月12日')) return run
      const ending = '<w:r><w:lastRenderedPageBreak/><w:t>18日</w:t></w:r>'
      return (
        '<w:bookmarkStart w:id="0" w:name="_GoBack"/><w:proofErr w:type="spellStart"/>' +
        run.replace('2027年4月12日', '2027年4月') +
        (revision ? '<w:ins w:id="1" w:author="Test">' + ending + '</w:ins>' : ending) +
        '<w:proofErr w:type="spellEnd"/><w:bookmarkEnd w:id="0"/>'
      )
    })
  parts[key] = strToU8(xml)
  parts['word/_rels/document.xml.rels'] = strToU8(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
  )
  parts['word/styles.xml'] = strToU8(
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/>' +
      '<w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style></w:styles>',
  )
  parts['[Content_Types].xml'] = strToU8(
    strFromU8(parts['[Content_Types].xml']).replace(
      '</Types>',
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    ),
  )
  return Buffer.from(zipSync(parts))
}

function convertWithWriter(executable: string, original: Buffer, format: 'docx' | 'pdf') {
  const dir = mkdtempSync(join(tmpdir(), 'studio-roundtrip-'))
  try {
    mkdirSync(join(dir, 'input'))
    const input = join(dir, 'input', '研修会.docx')
    writeFileSync(input, original)
    execFileSync(executable, [
      '-env:UserInstallation=' + pathToFileURL(join(dir, 'profile')).href,
      '--headless', '--convert-to', format, '--outdir', dir, input,
    ], { timeout: 30000 })
    const saved = readFileSync(join(dir, '研修会.' + format))
    expect(saved.equals(original)).toBe(false)
    return saved
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

for (const layout of layouts) {
  const position = layout === '一覧表' ? '表 1・2 行目・3 列目' : '第 4 段落'
  test(`S06 Word 再保存時の構造を模した ${layout} の分割日付と変更履歴を区別する`, async ({ page }) => {
    const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
    const original = await exportCopy(page, fixture.expected.after, 'docx', layout)
    const rows = page.locator('.proof-row')
    await click(page, 'Proof で検査')
    await compareFile(page, 'docx', resavedCopy(original, true))
    await expect(rows.locator('strong')).toHaveText(['EVT-07　未検証', 'EVT-08　未検証'])
    await expect(rows.first()).toContainText('変更履歴')
    await compareFile(page, 'docx', resavedCopy(original))
    await expect(rows.locator('strong')).toHaveText(['EVT-07　差異あり', 'EVT-08　一致'])
    await expect(rows.first().locator('.proof-position')).toHaveText(position)
    await rows.first().locator('summary').click()
    await expect(rows.first().locator('mark')).toHaveText('2027年4月18日')
    await expect(rows.last()).toContainText('2027年4月10日')
    await click(page, '原文の 7 行目を確認')
    await expect(page.locator('.source .current')).toContainText('2027年4月12日')
    await expect(page.locator('.status')).toHaveText('原稿と一致')
  })

  const writer = process.env.VICUGNA_SOFFICE
  if (writer) {
    const extract = process.env.VICUGNA_PDFTOTEXT
    if (extract) {
      test(`S05 Writer で印刷した ${layout} の見出しと本文を確認する`, async ({ page }) => {
        test.setTimeout(60000)
        const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
        const original = await exportCopy(page, fixture.expected.after, 'docx', layout)
        const pdf = convertWithWriter(writer, original, 'pdf')
        const text = execFileSync(extract, ['-enc', 'UTF-8', '-layout', '-', '-'], {
          input: pdf, encoding: 'utf8', timeout: 10000,
        }).replace(/\s/g, '')
        for (const value of fixture.export.mustInclude) expect(text).toContain(value)
        for (const value of fixture.export.mustExclude) expect(text).not.toContain(value)
        expect(text).toMatch(/研修会.*EVT-07.*2027年4月12日.*EVT-08.*2027年4月10日/)
      })
    }
    test(`S06 LibreOffice Writer で実際に再保存した ${layout} の DOCX を照合する`, async ({ page }) => {
      test.setTimeout(80000)
      const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
      const saved = convertWithWriter(writer, await exportCopy(page, fixture.external, 'docx', layout), 'docx')
      await open(page, fixture.expected.after)
      await click(page, 'Proof で検査')
      await compareFile(page, 'docx', saved)
      const rows = page.locator('.proof-row')
      await expect(rows.locator('strong')).toHaveText(['EVT-07　差異あり', 'EVT-08　一致'])
      await expect(rows.first().locator('.proof-position')).toHaveText(position)
      await expect(rows.first()).toContainText('2027年4月18日')
      await expect(rows.last()).toContainText('2027年4月10日')
    })
  }

  test(`S06 複数ページの ${layout} PDF で会場の折り返しと最終行の差異を確認する`, async ({ page }) => {
    test.setTimeout(80000)
    const venue = '市民文化センター第一会議室北館三階の受付前に集合'
    const lines = Array.from({ length: 42 }, (_, i) => {
      const id = String(i + 1).padStart(2, '0')
      return `| EVT-${id} | ${(i + 1) % 3 === 0 ? venue : '研修室'} | 2027年4月${i === 41 ? 18 : 12}日 |`
    })
    const text = ['# 研修会', '', '| ID | 会場 | 登録期限 |', '| --- | --- | --- |', ...lines, ''].join('\n')
    const changed = await exportCopy(page, text, 'pdf', layout)
    await open(page, text.replace('2027年4月18日', '2027年4月12日'))
    await click(page, 'Proof で検査')
    await compareFile(page, 'pdf', changed, 42)
    const rows = page.locator('.proof-row')
    await expect(rows.locator('.matches')).toHaveCount(41)
    await expect(page.getByRole('button', { name: '未検証 0' })).toBeDisabled()
    await click(page, '差異 1')
    await expect(rows).toHaveCount(1)
    await expect(rows.locator('strong')).toHaveText('EVT-42　差異あり')
    await expect(rows.locator('.proof-position')).toHaveText(/^[2-9]\d* ページ・[1-9]\d* 行目$/)
    const search = page.getByRole('searchbox', { name: '行IDで検索' })
    await search.fill('evt-01')
    await expect(rows).toHaveCount(0)
    await expect(page.getByRole('dialog')).toContainText('条件に合う行がありません')
    await click(page, 'すべて 42')
    await expect(rows.locator('strong')).toHaveText('EVT-01　一致')
    await search.fill('evt-42')
    await rows.locator('summary').click()
    await expect(rows.locator('mark')).toHaveText('2027年4月18日')
    await page.setViewportSize({ width: 375, height: 812 })
    expect(await page.locator('dialog').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
    await click(page, '原文の 46 行目を確認')
    await expect(page.locator('.source .current')).toContainText('EVT-42')
    await expect(page.locator('.source .current')).toContainText('2027年4月12日')
    await expect(page.locator('.status')).toHaveText('原稿と一致')
  })
}

test('S06 書き出し後の下書き変更と別原稿への切り替えで版を取り違えない', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  const original = await exportCopy(page, fixture.expected.after, 'html', layouts[1])
  await page.locator('tbody tr').first().locator('button').last().click()
  await click(page, '値を編集')
  await page.getByLabel('変更後の値').fill('2027年4月18日')
  await click(page, '下書きに反映')
  await click(page, 'Proof で検査')
  await compareFile(page, 'html', original)
  const version = page.locator('.export-version')
  await expect(version).toContainText('書き出し時と現在の下書きは異なります')
  await expect(version).toContainText('直前の書き出しと同じ内容')
  await expect(page.locator('.proof-row strong')).toHaveText(['EVT-07　差異あり', 'EVT-08　一致'])
  await page.keyboard.press('Escape')
  await click(page, '原稿を開く')
  await page.locator('input[type=file]').setInputFiles({
    name: '別原稿.md', mimeType: 'text/markdown', buffer: Buffer.from(fixture.expected.after),
  })
  await click(page, '下書きを破棄して開く')
  await click(page, 'Proof で検査')
  await compareFile(page, 'html', original)
  await expect(version).toHaveCount(0)
  await expect(page.locator('.proof-row strong')).toHaveText(['EVT-07　一致', 'EVT-08　一致'])
})
