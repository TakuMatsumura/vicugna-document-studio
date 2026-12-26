// Run explicitly with the Proof virtual environment on PATH. No mocked responses.
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  const path = await (await pending).path()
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
      name: '提出物.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer,
    })
    await expect(rows).toHaveCount(0)
    await click(page, '選んだファイルを照合')
    await expect(rows).toHaveCount(2)
  }
  await compare(original)
  await expect(rows.locator('strong')).toHaveText(['EVT-07　一致', 'EVT-08　一致'])
  const version = await page.locator('.proof-results p').first().innerText()
  await compare(edited)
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
  await expect(rows.first()).toContainText('画像')
  await page.keyboard.press('Escape')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  expect(readFileSync(path).equals(original)).toBe(true)
})

const layouts = ['一覧表', '行ごとに縦並び'] as const
const formats = { html: 'HTML', docx: 'Word', pdf: '印刷・PDF' } as const
type Format = keyof typeof formats

async function exportCopy(page: Page, text: string, format: Format, layout: string) {
  await open(page, text)
  await click(page, '書き出し')
  await click(page, formats[format])
  await page.getByRole('radio', { name: layout }).check()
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

async function compareFile(page: Page, format: Format, buffer: Buffer) {
  await page.locator('dialog input[type=file]').setInputFiles({
    name: '研修会.' + format,
    mimeType: 'application/octet-stream',
    buffer,
  })
  await expect(page.locator('dialog input[type=file]')).toHaveValue('')
  await expect(page.locator('.proof-row')).toHaveCount(0)
  await click(page, '選んだファイルを照合')
  await expect(page.locator('.proof-row')).toHaveCount(2, { timeout: 27000 })
}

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
