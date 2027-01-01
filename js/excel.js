/**
 * Pure, DOM-free OOXML (.xlsx) generator.
 *
 * The workbook is a minimal, valid SpreadsheetML package stored in an
 * uncompressed ZIP archive (method 0 / STORE) with CRC32 checksums. It works
 * in browsers and in Node.js without any third-party dependency.
 */

import { formatTimeLatin, topicIdForIndex } from './utils.js';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const STYLE = Object.freeze({
  title: 1,
  subtitle: 2,
  meta: 3,
  header: 4,
  text: 5,
  center: 6,
  booked: 7,
  available: 8,
});

const SHEET_NAME = 'سجل الحجوزات';
const DEFAULT_TITLE = 'سجل حجوزات البحوث والتقارير';

const HEADER_ROW = 4;
const FIRST_DATA_ROW = 5;

const COLUMN_WIDTHS = Object.freeze({
  index: 6,
  topic: 42,
  student: 22,
  note: 24,
  status: 13,
  time: 18,
});

const MAX_CELL_TEXT = 32767;

// Fixed DOS timestamp (2026-01-01 00:00:00) keeps generated archives deterministic.
const DOS_TIME = 0x0000;
const DOS_DATE = 0x5c21;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * Computes an IEEE 802.3 CRC32 checksum.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function textValue(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function stripInvalidXmlChars(value) {
  // XML 1.0 forbids most C0 control characters as well as U+FFFE and U+FFFF.
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function escapeXml(value) {
  return stripInvalidXmlChars(textValue(value))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Converts a 1-based column number to its Excel letter (1 -> A, 27 -> AA).
 * @param {number} columnNumber
 * @returns {string}
 */
function columnLetter(columnNumber) {
  let n = columnNumber;
  let letters = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function inlineCell(ref, styleId, value) {
  const raw = stripInvalidXmlChars(textValue(value)).slice(0, MAX_CELL_TEXT);
  if (raw === '') return `<c r="${ref}" s="${styleId}"/>`;
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(raw)}</t></is></c>`;
}

function numericCell(ref, styleId, value) {
  return `<c r="${ref}" s="${styleId}"><v>${value}</v></c>`;
}

function buildColumnWidths(teamSize, allowNote) {
  const widths = [COLUMN_WIDTHS.index, COLUMN_WIDTHS.topic];
  for (let i = 0; i < teamSize; i += 1) widths.push(COLUMN_WIDTHS.student);
  if (allowNote) widths.push(COLUMN_WIDTHS.note);
  widths.push(COLUMN_WIDTHS.status, COLUMN_WIDTHS.time);
  return widths;
}

function buildSheetXml({ title, course, teamSize, allowNote, noteRequired, topics, bookings }) {
  const headers = [
    'ت',
    'عنوان البحث',
    ...Array.from({ length: teamSize }, (_, index) => `الطالب ${index + 1}`),
    ...(allowNote ? ['الملاحظة / الشعبة'] : []),
    'الحالة',
    'وقت الحجز',
  ];

  const widths = buildColumnWidths(teamSize, allowNote);
  const columnCount = headers.length;
  const lastColumn = columnLetter(columnCount);

  const dataRows = topics.map((topic, index) => {
    const topicId = topicIdForIndex(index);
    const booking = hasOwn(bookings, topicId) && isRecord(bookings[topicId]) ? bookings[topicId] : null;
    const students = booking && Array.isArray(booking.students) ? booking.students : [];
    const studentNames = Array.from({ length: teamSize }, (_, slot) =>
      slot < students.length ? textValue(students[slot]) : '',
    );

    return {
      index: index + 1,
      topic: textValue(topic),
      students: studentNames,
      note: allowNote && booking ? textValue(booking.note) : '',
      booked: Boolean(booking),
      time: booking ? formatTimeLatin(textValue(booking.bookedAt)) : '',
    };
  });

  const bookedCount = dataRows.filter((row) => row.booked).length;
  const availableCount = dataRows.length - bookedCount;

  const notePolicy = !allowNote
    ? 'الملاحظات: غير مفعّلة'
    : noteRequired
      ? 'الملاحظات: إلزامية'
      : 'الملاحظات: اختيارية';

  const titleText = title || DEFAULT_TITLE;
  const infoText = `المادة: ${course || '—'}  |  حجم الفريق: ${teamSize}  |  ${notePolicy}`;
  const summaryText = `عدد المواضيع: ${topics.length}  |  المحجوزة: ${bookedCount}  |  المتاحة: ${availableCount}`;

  const lastRow = HEADER_ROW + dataRows.length;
  const tableRef = `A${HEADER_ROW}:${lastColumn}${lastRow}`;

  // Worksheet children follow the strict OOXML schema order:
  // sheetPr -> sheetViews -> cols -> sheetData -> autoFilter -> mergeCells
  // -> pageMargins -> pageSetup.
  let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  xml += '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
  xml += '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
  xml += '<sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0">';
  xml += `<pane ySplit="${HEADER_ROW}" topLeftCell="A${FIRST_DATA_ROW}" activePane="bottomLeft" state="frozen"/>`;
  xml += `<selection pane="bottomLeft" activeCell="A${FIRST_DATA_ROW}" sqref="A${FIRST_DATA_ROW}"/>`;
  xml += '</sheetView></sheetViews>';

  xml += '<cols>';
  widths.forEach((width, index) => {
    const columnNumber = index + 1;
    xml += `<col min="${columnNumber}" max="${columnNumber}" width="${width}" customWidth="1"/>`;
  });
  xml += '</cols>';

  xml += '<sheetData>';
  xml += `<row r="1" ht="30" customHeight="1">${inlineCell('A1', STYLE.title, titleText)}</row>`;
  xml += `<row r="2" ht="22" customHeight="1">${inlineCell('A2', STYLE.subtitle, infoText)}</row>`;
  xml += `<row r="3" ht="20" customHeight="1">${inlineCell('A3', STYLE.meta, summaryText)}</row>`;

  xml += `<row r="${HEADER_ROW}" ht="30" customHeight="1">`;
  headers.forEach((header, index) => {
    xml += inlineCell(`${columnLetter(index + 1)}${HEADER_ROW}`, STYLE.header, header);
  });
  xml += '</row>';

  dataRows.forEach((row, rowIndex) => {
    const rowNumber = FIRST_DATA_ROW + rowIndex;
    let column = 1;

    xml += `<row r="${rowNumber}">`;
    xml += numericCell(`${columnLetter(column)}${rowNumber}`, STYLE.center, row.index);
    column += 1;

    xml += inlineCell(`${columnLetter(column)}${rowNumber}`, STYLE.text, row.topic);
    column += 1;

    row.students.forEach((student) => {
      xml += inlineCell(`${columnLetter(column)}${rowNumber}`, STYLE.center, student);
      column += 1;
    });

    if (allowNote) {
      xml += inlineCell(`${columnLetter(column)}${rowNumber}`, STYLE.text, row.note);
      column += 1;
    }

    xml += inlineCell(
      `${columnLetter(column)}${rowNumber}`,
      row.booked ? STYLE.booked : STYLE.available,
      row.booked ? 'محجوز' : 'متاح',
    );
    column += 1;

    xml += inlineCell(`${columnLetter(column)}${rowNumber}`, STYLE.center, row.time);
    xml += '</row>';
  });

  xml += '</sheetData>';
  xml += `<autoFilter ref="${tableRef}"/>`;
  xml += '<mergeCells count="3">';
  xml += `<mergeCell ref="A1:${lastColumn}1"/>`;
  xml += `<mergeCell ref="A2:${lastColumn}2"/>`;
  xml += `<mergeCell ref="A3:${lastColumn}3"/>`;
  xml += '</mergeCells>';
  xml += '<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>';
  xml += '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  xml += '</worksheet>';

  return xml;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews>
    <workbookView rightToLeft="1"/>
  </bookViews>
  <sheets>
    <sheet name="${SHEET_NAME}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

const WORKBOOK_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="7">
    <font><sz val="11"/><color rgb="FF1F2937"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="16"/><color rgb="FF1F4E78"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF1F2937"/><name val="Arial"/><family val="2"/></font>
    <font><sz val="10"/><color rgb="FF4B5563"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF006100"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF9C5700"/><name val="Arial"/><family val="2"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFC6EFCE"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFEB9C"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"><color rgb="FFB7C3D0"/></left><right style="thin"><color rgb="FFB7C3D0"/></right><top style="thin"><color rgb="FFB7C3D0"/></top><bottom style="thin"><color rgb="FFB7C3D0"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
  <dxfs count="0"/>
  <tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;

/**
 * Builds an uncompressed ZIP archive (STORE / method 0) with CRC32 checksums.
 * @param {{ name: string, data: string | Uint8Array }[]} files
 * @returns {Uint8Array}
 */
function buildStoreZip(files) {
  const encoder = new TextEncoder();

  const entries = files.map((file) => {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;
    return {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      localOffset: 0,
    };
  });

  let localSize = 0;
  let centralSize = 0;

  for (const entry of entries) {
    localSize += 30 + entry.nameBytes.length + entry.dataBytes.length;
    centralSize += 46 + entry.nameBytes.length;
  }

  const totalSize = localSize + centralSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);
  let offset = 0;

  // Local file headers + stored file data.
  for (const entry of entries) {
    entry.localOffset = offset;

    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // version needed to extract
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // compression method: STORE
    view.setUint16(offset + 10, DOS_TIME, true);
    view.setUint16(offset + 12, DOS_DATE, true);
    view.setUint32(offset + 14, entry.crc, true);
    view.setUint32(offset + 18, entry.dataBytes.length, true);
    view.setUint32(offset + 22, entry.dataBytes.length, true);
    view.setUint16(offset + 26, entry.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // extra field length

    output.set(entry.nameBytes, offset + 30);
    output.set(entry.dataBytes, offset + 30 + entry.nameBytes.length);

    offset += 30 + entry.nameBytes.length + entry.dataBytes.length;
  }

  // Central directory headers.
  const centralOffset = offset;

  for (const entry of entries) {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true); // version made by
    view.setUint16(offset + 6, 20, true); // version needed to extract
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, DOS_TIME, true);
    view.setUint16(offset + 14, DOS_DATE, true);
    view.setUint32(offset + 16, entry.crc, true);
    view.setUint32(offset + 20, entry.dataBytes.length, true);
    view.setUint32(offset + 24, entry.dataBytes.length, true);
    view.setUint16(offset + 28, entry.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // extra field length
    view.setUint16(offset + 32, 0, true); // comment length
    view.setUint16(offset + 34, 0, true); // disk number start
    view.setUint16(offset + 36, 0, true); // internal attributes
    view.setUint32(offset + 38, 0, true); // external attributes
    view.setUint32(offset + 42, entry.localOffset, true);

    output.set(entry.nameBytes, offset + 46);
    offset += 46 + entry.nameBytes.length;
  }

  const actualCentralSize = offset - centralOffset;

  // End of central directory record.
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true); // number of this disk
  view.setUint16(offset + 6, 0, true); // disk with central directory
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, actualCentralSize, true);
  view.setUint32(offset + 16, centralOffset, true);
  view.setUint16(offset + 20, 0, true); // comment length
  offset += 22;

  if (offset !== output.length) {
    throw new Error('ZIP archive size mismatch.');
  }

  return output;
}

/**
 * Generates an RTL, styled, multi-column OOXML workbook for a round's bookings.
 *
 * @param {object} input
 * @param {object} input.roundMeta Round metadata: title, course, teamSize (1..6),
 *   allowNote, noteRequired, topics[].
 * @param {Record<string, { students?: string[], note?: string, bookedAt?: string }>} [input.bookings]
 *   Bookings keyed by topicId (topic_1, topic_2, ...).
 * @returns {Blob} An .xlsx Blob ready for download.
 */
export function generateExcelBlob(input = {}) {
  const source = isRecord(input) ? input : {};
  const meta = isRecord(source.roundMeta) ? source.roundMeta : {};
  const bookings = isRecord(source.bookings) ? source.bookings : {};

  const teamSize = meta.teamSize;
  if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 6) {
    throw new RangeError('teamSize must be an integer between 1 and 6.');
  }

  const allowNote = meta.allowNote === true;
  const noteRequired = meta.noteRequired === true;
  const topics = Array.isArray(meta.topics) ? meta.topics : [];

  const sheetXml = buildSheetXml({
    title: textValue(meta.title).trim(),
    course: textValue(meta.course).trim(),
    teamSize,
    allowNote,
    noteRequired,
    topics,
    bookings,
  });

  const zipBytes = buildStoreZip([
    { name: '[Content_Types].xml', data: CONTENT_TYPES_XML },
    { name: '_rels/.rels', data: ROOT_RELS_XML },
    { name: 'xl/workbook.xml', data: WORKBOOK_XML },
    { name: 'xl/_rels/workbook.xml.rels', data: WORKBOOK_RELS_XML },
    { name: 'xl/styles.xml', data: STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
  ]);

  return new Blob([zipBytes], { type: XLSX_MIME });
}