// Writes a small .xlsx workbook without any library. An .xlsx file is a ZIP of
// XML parts; the parts are stored uncompressed to keep this short.
import { isDate } from "./dates.js";

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const STYLE = { normal: 0, bold: 1, date: 2, amount: 3 };
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

const escapeXml = (text) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function cellXml(value, isHeader) {
  if (value === null || value === "") return "<c/>";
  if (typeof value === "number") return `<c s="${STYLE.amount}"><v>${value}</v></c>`;
  if (isDate(value)) {
    const serial = (Date.parse(`${value}T00:00:00Z`) - EXCEL_EPOCH) / 86_400_000;
    return `<c s="${STYLE.date}"><v>${serial}</v></c>`;
  }
  const style = isHeader ? STYLE.bold : STYLE.normal;
  return `<c s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function sheetXml(rows) {
  const body = rows
    .map((row, i) => `<row>${row.map((value) => cellXml(value, i === 0)).join("")}</row>`).join("");
  return `${HEAD}<worksheet xmlns="${NS}"><cols><col min="1" max="1" width="26" customWidth="1"/>`
    + `<col min="2" max="12" width="15" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`;
}

const STYLES = `${HEAD}<styleSheet xmlns="${NS}">`
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill>'
  + '<fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
  + '<cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/>'
  + '<xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="3" applyNumberFormat="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const littleEndian = (fields) => Uint8Array.from(
  fields.flatMap(([value, size]) =>
    Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff)),
);

function zip(files) {
  const encoder = new TextEncoder();
  const DOS_DATE = 0x21; // 1 Jan 1980, the earliest ZIP date
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(text);
    const shared = [[20, 2], [0x800, 2], [0, 2], [0, 2], [DOS_DATE, 2], [crc32(data), 4],
      [data.length, 4], [data.length, 4], [nameBytes.length, 2], [0, 2]];
    const header = littleEndian([[0x04034b50, 4], ...shared]);
    local.push(header, nameBytes, data);
    central.push(
      littleEndian([[0x02014b50, 4], [20, 2], ...shared, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]),
      nameBytes,
    );
    offset += header.length + nameBytes.length + data.length;
  }
  const count = Object.keys(files).length;
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = littleEndian([[0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2],
    [centralSize, 4], [offset, 4], [0, 2]]);
  return new Blob([...local, ...central, end], { type: `${TYPE}.sheet` });
}

/**
 * @param {{name: string, rows: (string | number | null)[][]}[]} sheets first row is the header
 * @returns {Blob}
 */
export function workbook(sheets) {
  const each = (render) => sheets.map((sheet, i) => render(sheet, i + 1)).join("");
  const files = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="${PKG}/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>`
      + each((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`)
      + "</Types>",
    "_rels/.rels": `${HEAD}<Relationships xmlns="${PKG}/relationships">`
      + `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>`
      + each((s, n) => `<sheet name="${escapeXml(s.name)}" sheetId="${n}" r:id="rId${n}"/>`)
      + "</sheets></workbook>",
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="${PKG}/relationships">`
      + each((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)
      + `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
  };
  sheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sheet.rows); });
  return zip(files);
}
