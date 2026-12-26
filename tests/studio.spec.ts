import { test, expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()
async function openFile(page: Page, text: string, name = '編集用.md') {
  await click(page, '原稿を開く')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '春の研修会のご案内' })).toBeVisible()
})
test('S02-A 変更箇所を反映前に表示し、取消後に ID に貼り付けても原文を保持する', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await openFile(page, fixture.before)
  const row = page.locator('tbody tr').first()
  const id = row.locator('button').first()
  const value = row.locator('button').last()
  await value.click()
  await click(page, '値を編集')
  const input = page.getByLabel('変更後の値')
  const diff = page.getByRole('region', { name: '変更箇所' })
  await expect(diff).toHaveText('反映前と同じ値です。')
  await expect(button(page, '下書きに反映')).toBeDisabled()
  await input.fill(fixture.edit.replacement)
  await expect(diff.locator('del')).toHaveText('0')
  await expect(diff.locator('ins')).toHaveText('2')
  await expect(value).toContainText(fixture.edit.initial)
  await click(page, 'キャンセル')
  await click(page, '値を編集')
  await expect(input).toHaveValue(fixture.edit.initial)
  await input.fill(fixture.edit.replacement)
  await input.press('Escape')
  await expect(input).toHaveCount(0)
  await id.click()
  await expect(page.locator('.locked')).toContainText('読み取り専用')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.writeText('EVT-99'))
  await id.focus()
  await page.keyboard.press('Control+v')
  await expect(id).toHaveText('EVT-07')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  await expect(button(page, '元に戻す')).toBeDisabled()
  await click(page, '書き出し')
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  expect(readFileSync(await (await pending).path(), 'utf8')).toBe(fixture.before)
})

test('S02-B 区切り・改行の入力を保持したまま反映を停止し、前の下書きへ戻す', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await openFile(page, fixture.before)
  await page.locator('tbody tr').first().locator('button').last().click()
  await click(page, '値を編集')
  const input = page.getByLabel('変更後の値')
  await input.fill(fixture.edit.replacement)
  await click(page, '下書きに反映')
  await click(page, '値を編集')
  for (const [value, message] of [['4月|13日', '縦線'], ['4月\n13日', '改行']]) {
    await input.fill(value)
    await click(page, '下書きに反映')
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(input).toHaveValue(value)
    await expect(page.locator('tbody tr').first()).toContainText(fixture.edit.replacement)
    await expect(page.locator('tbody tr').last()).toContainText(fixture.edit.initial)
  }
  await click(page, 'キャンセル')
  await click(page, '値を編集')
  await expect(input).toHaveValue(fixture.edit.replacement)
  await expect(button(page, '下書きに反映')).toBeDisabled()
  await click(page, 'キャンセル')
  await click(page, '元に戻す')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
})

test('S02 狭幅で長い入力・結合文字・HTML 断片の差分を安全に表示する', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.locator('h1 button').click()
  await click(page, '値を編集')
  const text = '👩‍💻Cafe\u0301'.repeat(50) + '<img src=x>'
  await page.getByLabel('変更後の値').fill(text)
  const diff = page.locator('.live-diff')
  await expect(diff.locator('ins')).toContainText(text)
  await expect(diff.locator('img')).toHaveCount(0)
  expect(await diff.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await click(page, 'キャンセル')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
})

test('提案を反映・保留、差分、取り消し、再実行、原稿の切替をキャンセル', async ({ page }) => {
  const output = page.locator('.schedule tr').nth(1)
  await expect(output).toContainText('2027年4月10日')
  await click(page, '下書きに反映')
  await expect(output).toContainText('2027年4月12日')
  await expect(page.locator('.flag')).toHaveText('反映済み')
  await click(page, '次の提案')
  await click(page, '保留')
  await expect(page.locator('.flag')).toHaveText('保留')
  await page.locator('.switch').getByText('差分').click()
  await expect(page.locator('.diff button')).toHaveCount(1)
  await expect(page.locator('.diff')).toContainText('EVT-07')
  await page.keyboard.press('Control+z')
  await expect(page.locator('.flag')).toHaveText('確認待ち')
  await click(page, '元に戻す')
  await expect(page.locator('.diff')).toContainText('変更はありません')
  await click(page, 'やり直す')
  await expect(page.locator('.diff')).toContainText('2027年4月12日')
  await openFile(page, '別の本文')
  await click(page, '現在の原稿に戻る')
  await expect(page.locator('.diff')).toContainText('2027年4月12日')
})
test('不正日付を保持し、訂正して反映。IMEイベントだけでは変更しない', async ({ page }) => {
  await click(page, '提案を修正')
  const input = page.getByLabel('変更後の値')
  await input.fill('2027年4月31日')
  await click(page, '下書きに反映')
  await expect(input).toHaveValue('2027年4月31日')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(input).toHaveAccessibleDescription('実在する日付を入力してください。')
  await input.dispatchEvent('compositionstart')
  await input.fill('2027年4月13日')
  await click(page, '下書きに反映')
  await input.dispatchEvent('compositionend')
  await input.press('Enter')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  await input.fill('2027年4月13日')
  await click(page, '下書きに反映')
  await expect(page.locator('.flag')).toHaveText('修正済み')
  await expect(page.locator('.comparison')).toContainText('2027年4月13日')
  await expect(page.locator('.explain')).toContainText('2027年4月12日')
  await click(page, '原稿の値に戻す')
  await expect(page.locator('.flag')).toHaveText('確認待ち')
})
test('原文とプレビューで対象行を維持。ID保護と却下を確認', async ({ page }) => {
  await click(page, '次の提案')
  await click(page, '却下')
  await expect(page.locator('.flag')).toHaveText('却下')
  await click(page, '却下を取り消す')
  await click(page, '原文')
  await expect(page.locator('.source .current')).toContainText('EVT-08')
  await click(page, 'プレビュー')
  await expect(page.locator('.chosen button')).toHaveAccessibleName(/EVT-08/)
  await page.locator('tbody tr').first().locator('button').first().click()
  await expect(page.locator('.locked')).toContainText('読み取り専用')
  await expect(button(page, '値を編集')).toHaveCount(0)
  await click(page, '行の詳細を表示')
  await expect(page.locator('.row-list button')).toHaveCount(4)
  await page.keyboard.press('Escape')
})
test('Markdownの編集結果、BOM、CRLF、未反映の値を実ファイルで確認', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await openFile(page, fixture.before)
  await page.locator('tbody tr').first().locator('button').last().click()
  await click(page, '値を編集')
  await page.getByLabel('変更後の値').fill(fixture.edit.replacement)
  await click(page, '下書きに反映')
  await expect(page.locator('.status')).toContainText('1 件')
  await click(page, '書き出し')
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  const download = await pending
  expect(readFileSync(await download.path(), 'utf8')).toBe(fixture.expected.after)
})
test('39列の末尾まで表示、長い日本語名、文書のHTMLは実行しない', async ({ page }) => {
  const columns = Array.from({ length: 39 }, (_, n) => '列' + (n + 1))
  const row = (values: string[]) => '| ' + values.join(' | ') + ' |'
  const text = [
    '# ' + '長いファイル名'.repeat(12),
    '<img src=x onerror=alert(1)>',
    row(columns),
    row(columns.map(() => '---')),
    row(columns.map((c) => c + 'の値')),
  ].join('\n')
  await openFile(page, text, '長い名前の原稿'.repeat(12) + '.md')
  await expect(page.locator('article img')).toHaveCount(0)
  await expect(page.locator('tbody td')).toHaveCount(39)
  await page.locator('tbody td:last-child button').click()
  await click(page, '行の詳細を表示')
  await expect(page.locator('.row-list button')).toHaveCount(39)
  for (const i of [1, 20, 39])
    await expect(page.locator('.row-list button').nth(i - 1)).toContainText('列' + i + 'の値')
  await page.keyboard.press('Escape')
  await click(page, '書き出し')
  await click(page, 'HTML')
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  const html = readFileSync(await (await pending).path(), 'utf8')
  expect(html).toContain('&lt;img')
  expect(html).not.toContain('<img')
})
test('モバイルの1行表示・目次への復帰', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.inspector')).toBeHidden()
  await page.locator('.chosen button').click()
  await click(page, '下書きに反映')
  await expect(page.locator('.flag')).toHaveText('反映済み')
  await click(page, '詳細を閉じる')
  await click(page, '目次を開く')
  await page.getByRole('navigation').getByText('お問い合わせ').click()
  await expect(page.locator('article h2').last()).toBeInViewport()
})
test('各幅でプレビュー・表・操作領域の横はみ出しなし', async ({ page }) => {
  for (const width of [320, 375, 390, 600, 768, 850, 851, 960, 1024, 1121, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    await page.waitForTimeout(60)
    const wide = await page
      .locator('.topbar,.toolbar,.canvas,.panel-content,.schedule,.nav,.grid-wrap')
      .evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
      )
    expect(wide, String(width)).toEqual([])
  }
})
test('入力中に別の欄へ移動しても値を保持し、書き出し時に注意を促す', async ({ page }) => {
  await click(page, '提案を修正')
  const input = page.getByLabel('変更後の値')
  await input.fill('2027年4月15日')
  await page.locator('tbody tr').nth(1).locator('button').last().click()
  await expect(page.locator('.comparison')).toContainText('2027年4月14日')
  await click(page, '前の提案')
  await expect(input).toHaveValue('2027年4月15日')
  await click(page, '書き出し')
  await expect(page.getByRole('dialog')).toContainText('入力中の 1 件は含まれません')
  await page.keyboard.press('Escape')
  await click(page, 'キャンセル')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
})
test('タッチでパネルを開いて提案を反映し、Escで表に復帰', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 360, height: 780 },
    hasTouch: true,
    isMobile: true,
  })
  await page.goto('/')
  await page.locator('.chosen button').tap()
  await button(page, '下書きに反映').tap()
  await expect(page.locator('.flag')).toHaveText('反映済み')
  await page.keyboard.press('Escape')
  await expect(page.locator('.inspector')).toHaveCount(0)
  await expect(page.locator('.chosen')).toHaveText('2027年4月12日')
  await page.close()
})
test('文字を拡大しても長い見出しと表が読める', async ({ page }) => {
  await page.locator('h1 button').click()
  await click(page, '値を編集')
  const title = '2027年度 新入社員向け地域別合同研修会のご案内'
  await page.getByLabel('変更後の値').fill(title)
  await click(page, '下書きに反映')
  await expect(page.locator('h1')).toHaveText(title)
  await expect(page.locator('.art')).toHaveCount(0)
  for (let i = 0; i < 8; i++) await click(page, '拡大')
  await expect(page.locator('.zoom')).toContainText('180%')
  const overflow = await page
    .locator('.paper,.grid-wrap,h1')
    .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length)
  expect(overflow).toBe(0)
})

test('外部版と自分の変更を元の値と比較し、破棄をキャンセルできる', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await openFile(page, fixture.before)
  await page.locator('tbody tr').first().locator('button').last().click()
  await click(page, '値を編集')
  await page.getByLabel('変更後の値').fill(fixture.edit.replacement)
  await click(page, '下書きに反映')
  await expect(page.locator('.status')).toContainText('1 件')
  const compare = async (text: string) => {
    await click(page, '原稿を開く')
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), click(page, '外部更新と比較')])
    await picker.setFiles({ name: '外部版.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  }
  await compare(fixture.external)
  await expect(page.locator('.revisions strong')).toContainText('EVT-07')
  await expect(page.locator('.revisions span')).toHaveText([
    '2027年4月10日',
    '2027年4月12日',
    '2027年4月18日',
  ])
  await click(page, '外部版を新しい原稿として開く')
  await click(page, '現在の原稿に戻る')
  await expect(page.locator('tbody tr').first()).toContainText('2027年4月12日')
  await compare(fixture.external.replace('D-483', 'D-484'))
  await expect(page.locator('.revisions strong')).toHaveText('原文')
  await expect(page.locator('.revisions span').last()).toContainText('D-484')
  await click(page, '現在の下書きに戻る')
  await expect(page.locator('.status')).toContainText('1 件')
})
test('原文を表示中でも印刷するのは本文だけ。Word の2様式をダウンロードできる', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await openFile(page, fixture.expected.after)
  await click(page, '原文')
  await expect(page.locator('.source')).toContainText('staff-only')
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(page.locator('.published')).toContainText('EVT-07')
  await expect(page.locator('.published')).not.toContainText('staff-only')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('.published')).toHaveCount(0)
  for (const layout of ['一覧表', '行ごとに縦並び']) {
    await click(page, '書き出し')
    await click(page, 'Word')
    await page.getByLabel(layout).check()
    const pending = page.waitForEvent('download')
    await click(page, 'コピーをダウンロード')
    const result = await pending
    expect(result.suggestedFilename()).toMatch(/\.docx$/)
    const zip = readFileSync(await result.path())
    expect(zip.toString('ascii', 0, 2)).toBe('PK')
    const body = strFromU8(unzipSync(zip)['word/document.xml'])
    expect(body).not.toContain('staff-only')
    if (layout === '一覧表') {
      // WordprocessingML では見出しセルの網かけに w:val が必須。
      const shades = body.match(/<w:shd\b[^>]*>/g) ?? []
      expect(shades.length).toBeGreaterThan(0)
      for (const shade of shades) expect(shade).toContain('w:val="clear"')
    }
  }
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  await expect(page.locator('.source')).toContainText('D-483')
})
test('S05 列の除外を印刷にも適用し、編集用コピーと別の原稿には引き継がない', async ({ page }) => {
  const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf8'))
  await openFile(page, fixture.expected.after)
  await click(page, '書き出し')
  await click(page, 'Word')
  await page.getByRole('checkbox', { name: '登録期限' }).uncheck()
  await expect(page.getByRole('dialog')).toContainText('ID と登録期限の両方')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(page.locator('.published')).toContainText('EVT-07')
  await expect(page.locator('.published')).not.toContainText('登録期限')
  await expect(page.locator('.published')).not.toContainText('4月12日')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await click(page, '書き出し')
  const pending = page.waitForEvent('download')
  await click(page, 'コピーをダウンロード')
  expect(readFileSync(await (await pending).path(), 'utf8')).toBe(fixture.expected.after)
  await openFile(page, fixture.before, '別原稿.md')
  await click(page, '書き出し')
  await click(page, 'HTML')
  await expect(page.getByRole('checkbox', { name: '登録期限' })).toBeChecked()
})
test('Proof の停止中と過去の応答は未検証とし、対応する指摘から原文へ移動する', async ({ page }) => {
  await openFile(page, '# 研修会\n<!-- 【要記入】 -->')
  await expect(page.locator('h1')).toHaveText('研修会')
  let scenario = 'offline'
  await page.route('**/proof', (route) => {
    if (scenario === 'offline') return route.fulfill({ status: 503 })
    const requestId = scenario === 'old' ? 'past' : route.request().headers()['x-vicugna-request']
    const lines = scenario === 'missing' ? [] : scenario === 'duplicate' ? [2, 2] : [2]
    return route.fulfill({ json: { requestId, engineVersion: 'mock', lines } })
  })
  await click(page, 'Proof で検査')
  for (const status of ['offline', 'old', 'missing', 'duplicate']) {
    scenario = status
    await click(page, '下書きを検査')
    await expect(page.getByRole('alert')).toContainText('未検証')
    await expect(page.getByRole('dialog')).not.toContainText('指定の未記入印はありません')
  }
  scenario = 'current'
  await click(page, '下書きを検査')
  await click(page, '原文の 2 行目を確認')
  await expect(page.locator('.source .current')).toContainText('【要記入】')
})
test('Chromium の変換中と確定時には反映せず、明示操作で1件だけ変更する', async ({ page }) => {
  await page.locator('h1 button').click()
  await click(page, '値を編集')
  const input = page.getByLabel('変更後の値')
  await input.fill('')
  const session = await page.context().newCDPSession(page)
  await session.send('Input.imeSetComposition', {
    text: 'けんしゅう',
    selectionStart: 5,
    selectionEnd: 5,
  })
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  await session.send('Input.insertText', { text: '研修' })
  await expect(input).toHaveValue('研修')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  await click(page, '下書きに反映')
  await expect(page.locator('.status')).toContainText('1 件')
  await expect(page.locator('h1')).toHaveText('研修')
  await click(page, '元に戻す')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
})

test('照合中に別の出力版の応答が届いても、一致と表示しない', async ({ page }) => {
  await page.route('**/proof/fields', (route) =>
    route.fulfill({
      json: {
        requestId: route.request().headers()['x-vicugna-request'],
        engineVersion: 'mock',
        outputSha256: 'old',
        sourceSha256: 'old',
        rows: [],
      },
    }),
  )
  await click(page, 'Proof で検査')
  await page.locator('dialog input').setInputFiles({
    name: '前版.docx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('旧版'),
  })
  await click(page, '選んだファイルを照合')
  await expect(page.getByRole('alert')).toContainText('旧版の結果を破棄')
  await expect(page.locator('.proof-row')).toHaveCount(0)
})

test('再提案の依頼は画面内に記録し、下書きへ反映しない', async ({ page }) => {
  await click(page, '再提案を依頼')
  await expect(page.locator('.flag')).toHaveText('再提案待ち')
  await expect(page.locator('.origin')).toContainText('外部には送信されません')
  await expect(page.locator('.status')).toHaveText('原稿と一致')
  await click(page, '依頼を取り消す')
  await expect(page.locator('.flag')).toHaveText('確認待ち')
})

test('S07-B 人の修正と元案を区別し、別項目への再提案依頼を取り消しても修正を維持する', async ({ page }) => {
  let downloads = 0
  page.on('download', () => { downloads++ })
  await page.getByText('根拠と関連項目').click()
  await expect(page.locator('.explain details')).toContainText('EVT-07')
  await expect(page.locator('.explain details')).toContainText('4月20日（火）')
  await click(page, '提案を修正')
  await page.getByLabel('変更後の値').fill('2027年4月13日')
  await click(page, '下書きに反映')
  await click(page, '次の提案')
  await click(page, '再提案を依頼')
  await expect(page.locator('.flag')).toHaveText('再提案待ち')
  await expect(page.locator('.schedule tr').nth(2)).toContainText('2027年4月10日')
  await click(page, '元に戻す')
  await expect(page.locator('.flag')).toHaveText('確認待ち')
  await click(page, '却下')
  await expect(page.locator('.flag')).toHaveText('却下')
  await click(page, '前の提案')
  await expect(page.locator('.flag')).toHaveText('修正済み')
  await expect(page.locator('.comparison')).toContainText('2027年4月13日')
  await expect(page.locator('.explain')).toContainText('元の提案　2027年4月12日')
  await page.locator('.switch').getByText('差分').click()
  await expect(page.locator('.diff button')).toHaveCount(1)
  expect(downloads).toBe(0)
})

test('PDF の位置と候補の上限を検証し、ファイル再選択時に絞り込みと根拠を消去する', async ({ page }) => {
  const reference = '2027年4月12日'
  const targets = ['EVT-01', 'EVT-02', 'EVT-03'].map((id, i) => ({ id, reference, line: i + 5 }))
  const text = ['# 研修会', '', '| ID | 登録期限 |', '| --- | --- |',
    ...targets.map(({ id }) => `| ${id} | ${reference} |`), ''].join('\n')
  await openFile(page, text)
  await expect(page.locator('h1')).toHaveText('研修会')
  let number = 65
  let count = 2
  let actual = reference
  const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
  await page.route('**/proof/fields', (route) => {
    const request = route.request()
    const body = request.postDataBuffer()!
    const length = Number(request.headers()['x-vicugna-draft-bytes'])
    const candidates = Array.from({ length: count }, (_, index) => ({
      value: reference, location: { kind: 'page', number: index + 1, line: 3 },
    }))
    return route.fulfill({ json: {
      requestId: request.headers()['x-vicugna-request'], engineVersion: 'mock',
      sourceSha256: digest(body.subarray(0, length)), outputSha256: digest(body.subarray(length)),
      rows: [
        { ...targets[0], status: 'matches', actual, cell: { kind: 'page', number, line: 1 } },
        { ...targets[1], status: 'unverified', reason: 'multiple-candidates', candidates },
        { ...targets[2], status: 'findings', actual: '2027年4月18日', cell: { kind: 'page', number: 2, line: 4 } },
      ],
    } })
  })
  await click(page, 'Proof で検査')
  const choose = () => page.locator('dialog input[type=file]').setInputFiles({
    name: '研修会.pdf', mimeType: 'application/pdf', buffer: Buffer.from('模擬応答用'),
  })
  await choose()
  const rows = page.locator('.proof-row')
  for (const values of [[65, 2], [64, 33]]) {
    number = values[0]
    count = values[1]
    await click(page, '選んだファイルを照合')
    await expect(page.getByRole('alert')).toContainText('未検証')
    await expect(rows).toHaveCount(0)
  }
  count = 2
  for (const invalid of ['2027年4月18日', '2027年4月31日', '2027-04/12']) {
    actual = invalid
    await click(page, '選んだファイルを照合')
    await expect(page.getByRole('alert')).toContainText('未検証')
    await expect(rows).toHaveCount(0)
  }
  actual = '２０２７/０４/１２'
  await click(page, '選んだファイルを照合')
  await expect(rows.first().locator('.proof-position')).toHaveText('64 ページ・1 行目')
  await click(page, '未検証 1')
  const search = page.getByRole('searchbox', { name: '行IDで検索' })
  await search.fill('02')
  await expect(rows.locator('strong')).toHaveText('EVT-02　未検証')
  await rows.locator('summary').click()
  await expect(rows.locator('.proof-cell div')).toHaveText(['1 ページ・3 行目', '2 ページ・3 行目'])
  await choose()
  await expect(rows).toHaveCount(0)
  await expect(search).toHaveCount(0)
  await click(page, '選んだファイルを照合')
  await expect(rows).toHaveCount(3)
  await expect(search).toHaveValue('')
  await expect(button(page, 'すべて 3')).toHaveAttribute('aria-pressed', 'true')
  await expect(rows.locator('details[open]')).toHaveCount(0)
})
