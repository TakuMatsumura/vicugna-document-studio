import { strToU8, zipSync } from 'fflate'

export type Layout = 'table' | 'list'
export type Published = ({ text: string; level?: number } | { rows: string[][] })[]

// Only public text and table values cross this boundary. Never package the draft, metadata or history.
function escapeText(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function markup(blocks: Published) {
  return blocks
    .map((block) => {
      if ('text' in block) {
        const tag = block.level ? 'h' + block.level : 'p'
        return '<' + tag + '>' + escapeText(block.text) + '</' + tag + '>'
      }
      const [header, ...rows] = block.rows
      const row = (values: string[], tag: 'td' | 'th') =>
        '<tr>' +
        values.map((text) => '<' + tag + '>' + escapeText(text) + '</' + tag + '>').join('') +
        '</tr>'
      return (
        '<table><thead>' +
        row(header, 'th') +
        '</thead><tbody>' +
        rows.map((r) => row(r, 'td')).join('') +
        '</tbody></table>'
      )
    })
    .join('\n')
}

export const paperStyle = `
.published{color:#183e37;line-height:1.85;font-family:Arial,"Noto Sans CJK JP",sans-serif;overflow-wrap:anywhere;max-width:48em;margin:auto}
.published h1,.published h2,.published h3{line-height:1.5;break-after:avoid;margin:1.3em 0 .5em}
.published h1{font-size:1.85em;border-bottom:2px solid #136452;padding-bottom:.45em}
.published h2{font-size:1.32em;border-left:4px solid #196756;padding-left:.65em}
.published h3{font-size:1.12em;color:#146350}
.published p{margin:.35em 0}
.published table{width:100%;border-collapse:collapse;table-layout:fixed;margin:1em 0;font-size:.93em}
.published th,.published td{white-space:normal;min-width:0;font-weight:400;padding:.55em;border:1px solid #bacfc5;text-align:left;vertical-align:top}
.published th{background:#edf5f1;font-weight:700}
.published tr{break-inside:avoid}
@page{size:A4;margin:18mm}
@media print{.published{print-color-adjust:exact;font-size:11pt}}
`

export function html(blocks: Published) {
  return (
    '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>文書</title><style>' +
    paperStyle +
    '</style></head><body><article class="published">' +
    markup(blocks) +
    '</article></body></html>'
  )
}

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const xml = (value: string) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value)
const pageWidth = 9720 // twentieths of a point, after margins

// Writer can lose Japanese titles next to emoji when falling back to a Latin-only font.
function paragraph(text: string, level = 0, header = false) {
  const size = level === 1 ? 36 : level ? 28 : 22
  return (
    '<w:p><w:pPr>' +
    (level ? '<w:keepNext/>' : '') +
    '<w:spacing w:before="' +
    (level ? 240 : 60) +
    '" w:after="100"/>' +
    (level ? '<w:outlineLvl w:val="' + (level - 1) + '"/>' : '') +
    '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="Noto Sans CJK JP"/>' +
    (level || header ? '<w:b/>' : '') +
    '<w:color w:val="' +
    (level ? '125F50' : '193830') +
    '"/><w:sz w:val="' +
    size +
    '"/><w:lang w:eastAsia="ja-JP"/>' +
    '</w:rPr><w:t xml:space="preserve">' +
    escapeText(text) +
    '</w:t></w:r></w:p>'
  )
}

function table(rows: string[][]) {
  const width = Math.floor(pageWidth / rows[0].length)
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => '<w:' + side + ' w:val="single" w:sz="5" w:color="C2D7CE"/>')
    .join('')
  const grid = rows[0].map(() => '<w:gridCol w:w="' + width + '"/>').join('')
  const body = rows
    .map(
      (row, i) =>
        '<w:tr><w:trPr><w:cantSplit/>' +
        (i === 0 ? '<w:tblHeader/>' : '') +
        '</w:trPr>' +
        row
          .map(
            (text) =>
              '<w:tc><w:tcPr><w:tcW w:w="' +
              width +
              '" w:type="dxa"/>' +
              (i === 0 ? '<w:shd w:val="clear" w:fill="E5F2EC"/>' : '') +
              '</w:tcPr>' +
              paragraph(text, 0, i === 0) +
              '</w:tc>',
          )
          .join('') +
        '</w:tr>',
    )
    .join('')
  return (
    '<w:tbl><w:tblPr><w:tblW w:w="' +
    pageWidth +
    '" w:type="dxa"/><w:tblBorders>' +
    borders +
    '</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' +
    grid +
    '</w:tblGrid>' +
    body +
    '</w:tbl><w:p/>'
  )
}

export function word(blocks: Published) {
  const content = blocks.map((b) => ('text' in b ? paragraph(b.text, b.level) : table(b.rows))).join('')
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/.test(content))
    throw Error('Word で扱えない制御文字があります。原文を確認してください。')
  const section =
    '<w:sectPr><w:pgSz w:w="11900" w:h="16838"/><w:pgMar w:top="1090" w:right="1090" w:bottom="1090" w:left="1090" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>'
  const zip = zipSync({
    '[Content_Types].xml': xml(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    '_rels/.rels': xml(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/document.xml': xml(
      '<w:document xmlns:w="' +
        wordNamespace +
        '"><w:body>' +
        content +
        section +
        '</w:body></w:document>',
    ),
  })
  return new Blob([new Uint8Array(zip)], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}
