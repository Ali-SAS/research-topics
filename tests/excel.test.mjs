import test from 'node:test';
import assert from 'node:assert/strict';

import { generateExcelBlob, crc32, XLSX_MIME } from '../js/excel.js';
import { formatTimeLatin } from '../js/utils.js';

const ENTRY_NAMES = [
  '[Content_Types].xml',
  '_rels/.rels',
  'xl/workbook.xml',
  'xl/_rels/workbook.xml.rels',
  'xl/styles.xml',
  'xl/worksheets/sheet1.xml',
];

// ---------------------------------------------------------------------------
// Test helpers (independent ZIP parser, XML checker and sheet reader)
// ---------------------------------------------------------------------------

function localIso(year, monthIndex, day, hour, minute, second = 0) {
  return new Date(year, monthIndex, day, hour, minute, second).toISOString();
}

function referenceCrc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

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

function getAttr(attributes, name) {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes);
  return match ? match[1] : null;
}

/**
 * Parses the generated ZIP archive and validates every structural field.
 * Only uncompressed (STORE / method 0) entries are supported by this reader.
 */
function parseZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: true });

  assert.ok(bytes.length >= 22, 'archive too small');
  const eocd = bytes.length - 22;

  assert.equal(view.getUint32(eocd, true), 0x06054b50, 'EOCD signature');
  assert.equal(view.getUint16(eocd + 4, true), 0, 'EOCD disk number');
  assert.equal(view.getUint16(eocd + 6, true), 0, 'EOCD central-directory disk');
  const diskEntries = view.getUint16(eocd + 8, true);
  const entryCount = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const commentLength = view.getUint16(eocd + 20, true);

  assert.equal(diskEntries, entryCount, 'entries on this disk');
  assert.equal(commentLength, 0, 'ZIP comment length');
  assert.equal(centralOffset + centralSize, eocd, 'central directory must end at EOCD');

  const entries = new Map();
  let position = centralOffset;

  for (let index = 0; index < entryCount; index += 1) {
    assert.equal(view.getUint32(position, true), 0x02014b50, 'central directory signature');

    const versionMadeBy = view.getUint16(position + 4, true);
    const versionNeeded = view.getUint16(position + 6, true);
    const flags = view.getUint16(position + 8, true);
    const method = view.getUint16(position + 10, true);
    const dosTime = view.getUint16(position + 12, true);
    const dosDate = view.getUint16(position + 14, true);
    const crc = view.getUint32(position + 16, true);
    const compressedSize = view.getUint32(position + 20, true);
    const uncompressedSize = view.getUint32(position + 24, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const entryCommentLength = view.getUint16(position + 32, true);
    const localOffset = view.getUint32(position + 42, true);

    const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));

    assert.equal(versionMadeBy, 20, `${name}: version made by`);
    assert.equal(versionNeeded, 20, `${name}: version needed`);
    assert.equal(flags, 0x0800, `${name}: UTF-8 filename flag`);
    assert.equal(method, 0, `${name}: compression method must be STORE`);
    assert.equal(compressedSize, uncompressedSize, `${name}: stored data must not be compressed`);
    assert.equal(extraLength, 0, `${name}: extra field length`);
    assert.equal(entryCommentLength, 0, `${name}: entry comment length`);

    // Local file header.
    assert.equal(view.getUint32(localOffset, true), 0x04034b50, `${name}: local header signature`);
    assert.equal(view.getUint16(localOffset + 4, true), 20, `${name}: local version needed`);
    assert.equal(view.getUint16(localOffset + 6, true), 0x0800, `${name}: local flags`);
    assert.equal(view.getUint16(localOffset + 8, true), 0, `${name}: local method`);
    assert.equal(view.getUint16(localOffset + 10, true), dosTime, `${name}: local time`);
    assert.equal(view.getUint16(localOffset + 12, true), dosDate, `${name}: local date`);
    assert.equal(view.getUint32(localOffset + 14, true), crc, `${name}: local CRC`);
    assert.equal(view.getUint32(localOffset + 18, true), compressedSize, `${name}: local compressed size`);
    assert.equal(view.getUint32(localOffset + 22, true), uncompressedSize, `${name}: local uncompressed size`);

    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    assert.equal(localNameLength, nameLength, `${name}: local filename length`);
    assert.equal(localExtraLength, 0, `${name}: local extra length`);

    const localName = decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength));
    assert.equal(localName, name, `${name}: local filename`);

    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    assert.ok(dataStart + compressedSize <= centralOffset, `${name}: data overlaps central directory`);

    const data = bytes.subarray(dataStart, dataStart + compressedSize);
    assert.equal(referenceCrc32(data), crc, `${name}: CRC32 mismatch`);
    assert.equal(crc32(data), crc, `${name}: exported crc32 mismatch`);

    assert.ok(!entries.has(name), `${name}: duplicate archive entry`);
    entries.set(name, {
      name,
      text: decoder.decode(data),
      data,
      crc,
      flags,
      method,
      dosTime,
      dosDate,
      localOffset,
      compressedSize,
      uncompressedSize,
    });

    position += 46 + nameLength + extraLength + entryCommentLength;
  }

  assert.equal(position, eocd, 'central directory parsing must end at EOCD');

  return { entries, entryCount, centralSize, centralOffset, eocd };
}

function findTagEnd(xml, start) {
  let quote = null;
  for (let i = start; i < xml.length; i += 1) {
    const character = xml[i];
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '>') {
      return i;
    }
  }
  return -1;
}

const UNESCAPED_AMPERSAND = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

/** Minimal zero-dependency XML 1.0 well-formedness checker. */
function assertWellFormedXml(xml, label = 'xml') {
  assert.equal(typeof xml, 'string', `${label}: expected XML text`);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), `${label}: XML declaration`);

  const stack = [];
  let rootCount = 0;
  let position = 0;

  const checkText = (text, where) => {
    assert.ok(!UNESCAPED_AMPERSAND.test(text), `${label}: unescaped ampersand in ${where}`);
    assert.ok(!text.includes(']]>'), `${label}: illegal ]]> in ${where}`);
    if (stack.length === 0) {
      assert.equal(text.trim(), '', `${label}: text outside the root element`);
    }
  };

  while (position < xml.length) {
    const lt = xml.indexOf('<', position);
    if (lt === -1) {
      checkText(xml.slice(position), 'text');
      break;
    }
    if (lt > position) checkText(xml.slice(position, lt), 'text');

    const gt = findTagEnd(xml, lt + 1);
    assert.notEqual(gt, -1, `${label}: unterminated tag at offset ${lt}`);
    const raw = xml.slice(lt, gt + 1);

    if (raw.startsWith('<?')) {
      assert.ok(raw.endsWith('?>'), `${label}: malformed processing instruction`);
      position = gt + 1;
      continue;
    }

    if (raw.startsWith('<!--')) {
      const end = xml.indexOf('-->', lt + 4);
      assert.notEqual(end, -1, `${label}: unterminated comment`);
      position = end + 3;
      continue;
    }

    assert.ok(!raw.startsWith('<!'), `${label}: unexpected declaration ${raw.slice(0, 20)}`);

    if (raw.startsWith('</')) {
      const name = raw.slice(2, -1).trim();
      assert.match(name, /^[A-Za-z_][\w.:-]*$/, `${label}: invalid closing tag ${raw}`);
      assert.ok(stack.length > 0, `${label}: closing </${name}> without an open tag`);
      assert.equal(stack.pop(), name, `${label}: mismatched closing tag </${name}>`);
      position = gt + 1;
      continue;
    }

    let body = raw.slice(1, -1);
    const selfClosing = /\/\s*$/.test(body);
    if (selfClosing) body = body.replace(/\/\s*$/, '');

    const nameMatch = /^([A-Za-z_][\w.:-]*)/.exec(body);
    assert.ok(nameMatch, `${label}: invalid opening tag ${raw.slice(0, 40)}`);
    const name = nameMatch[1];

    let rest = body.slice(name.length);
    if (rest.length > 0) {
      assert.match(rest, /^\s/, `${label}: missing whitespace after <${name}>`);
      rest = rest.trimStart();
      const seenAttributes = new Set();

      while (rest.length > 0) {
        const attrMatch = /^([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(rest);
        assert.ok(
          attrMatch,
          `${label}: malformed attribute in <${name}> near ${JSON.stringify(rest.slice(0, 30))}`,
        );
        const attrName = attrMatch[1];
        const attrValue = attrMatch[2] !== undefined ? attrMatch[2] : attrMatch[3];

        assert.ok(!seenAttributes.has(attrName), `${label}: duplicate attribute ${attrName}`);
        seenAttributes.add(attrName);
        assert.ok(!attrValue.includes('<'), `${label}: raw < in attribute ${attrName}`);
        assert.ok(!UNESCAPED_AMPERSAND.test(attrValue), `${label}: unescaped & in attribute ${attrName}`);

        rest = rest.slice(attrMatch[0].length);
        if (rest.length > 0) {
          assert.match(rest, /^\s/, `${label}: missing whitespace between attributes in <${name}>`);
          rest = rest.trimStart();
        }
      }
    }

    if (stack.length === 0) rootCount += 1;
    if (!selfClosing) stack.push(name);
    position = gt + 1;
  }

  assert.equal(stack.length, 0, `${label}: unclosed tags: ${stack.join(', ')}`);
  assert.equal(rootCount, 1, `${label}: expected exactly one root element`);
}

async function loadWorkbook(input) {
  const blob = generateExcelBlob(input);
  assert.ok(blob instanceof Blob, 'generateExcelBlob must return a Blob');
  assert.equal(blob.type, XLSX_MIME);

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const archive = parseZip(bytes);

  for (const [name, entry] of archive.entries) {
    assertWellFormedXml(entry.text, name);
  }

  return { blob, bytes, archive, entries: archive.entries };
}

function unescapeXml(value) {
  return value.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#\d+);/g, (match, entity) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
  });
}

function parseRows(sheetXml) {
  const sheetData = /<sheetData>([\s\S]*?)<\/sheetData>/.exec(sheetXml);
  assert.ok(sheetData, 'sheetData element is missing');

  const rows = new Map();
  const rowPattern = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

  for (const rowMatch of sheetData[1].matchAll(rowPattern)) {
    const rowNumber = Number(getAttr(rowMatch[1], 'r'));
    assert.ok(Number.isInteger(rowNumber) && !rows.has(rowNumber), `invalid or duplicate row ${rowNumber}`);

    const cells = new Map();

    for (const cellMatch of rowMatch[2].matchAll(cellPattern)) {
      const ref = getAttr(cellMatch[1], 'r');
      const style = Number(getAttr(cellMatch[1], 's'));
      const type = getAttr(cellMatch[1], 't');
      const inner = cellMatch[2] || '';

      let value = null;
      if (type === 'inlineStr') {
        const textMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(inner);
        assert.ok(textMatch, `inlineStr cell ${ref} is missing <t>`);
        value = unescapeXml(textMatch[1]);
      } else {
        const valueMatch = /<v>([\s\S]*?)<\/v>/.exec(inner);
        value = valueMatch ? Number(valueMatch[1]) : null;
      }

      assert.ok(!cells.has(ref), `duplicate cell ${ref}`);
      cells.set(ref, { ref, style, type, value });
    }

    rows.set(rowNumber, { rowNumber, cells });
  }

  return rows;
}

function cellsForRow(rows, rowNumber) {
  const row = rows.get(rowNumber);
  assert.ok(row, `row ${rowNumber} is missing`);
  return [...row.cells.values()];
}

function cellByRef(rows, ref) {
  const rowNumber = Number(ref.replace(/^[A-Z]+/, ''));
  const row = rows.get(rowNumber);
  assert.ok(row, `row for ${ref} is missing`);
  const cell = row.cells.get(ref);
  assert.ok(cell, `cell ${ref} is missing`);
  return cell;
}

function columnDefinitions(sheetXml) {
  const section = /<cols>([\s\S]*?)<\/cols>/.exec(sheetXml);
  assert.ok(section, 'cols element is missing');
  return [...section[1].matchAll(/<col\b([^>]*?)\/>/g)].map((match) => ({
    min: Number(getAttr(match[1], 'min')),
    max: Number(getAttr(match[1], 'max')),
    width: Number(getAttr(match[1], 'width')),
    customWidth: getAttr(match[1], 'customWidth'),
  }));
}

function mergeRefs(sheetXml) {
  return [...sheetXml.matchAll(/<mergeCell ref="([^"]+)"\/>/g)].map((match) => match[1]);
}

function topLevelWorksheetElements(sheetXml) {
  const openTag = /<worksheet\b[^>]*>/.exec(sheetXml);
  assert.ok(openTag, 'worksheet opening tag is missing');
  const inner = sheetXml.slice(openTag.index + openTag[0].length, sheetXml.lastIndexOf('</worksheet>'));

  const names = [];
  let depth = 0;
  const tokenPattern = /<(\/?)([A-Za-z_][\w.:-]*)\b[^>]*?(\/?)>/g;

  for (const match of inner.matchAll(tokenPattern)) {
    const closing = match[1] === '/';
    const name = match[2];
    const selfClosing = match[3] === '/';

    if (closing) {
      depth -= 1;
      continue;
    }
    if (depth === 0) names.push(name);
    if (!selfClosing) depth += 1;
  }

  assert.equal(depth, 0, 'unbalanced worksheet markup');
  return names;
}

function styleSection(xml, parent) {
  const opening = new RegExp(`<${parent}\\b([^>]*)>`).exec(xml);
  const section = new RegExp(`<${parent}\\b[^>]*>([\\s\\S]*?)<\\/${parent}>`).exec(xml);
  assert.ok(opening && section, `${parent} section is missing`);
  return { attributes: opening[1], inner: section[1] };
}

// ---------------------------------------------------------------------------
// CRC32 and ZIP/OOXML package tests
// ---------------------------------------------------------------------------

test('crc32 matches the standard IEEE test vector', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
});

test('generates a valid uncompressed OOXML archive with all required parts', async () => {
  const { archive, entries, bytes } = await loadWorkbook({
    roundMeta: {
      title: 'بحوث الفصل الأول',
      course: 'هندسة البرمجيات',
      teamSize: 2,
      allowNote: true,
      noteRequired: false,
      topics: ['موضوع أول', 'موضوع ثان'],
    },
    bookings: {
      topic_1: {
        students: ['أحمد علي', 'سارة محمد'],
        note: 'شعبة أ',
        bookedAt: localIso(2026, 11, 31, 18, 5),
      },
    },
  });

  // Map iteration order follows the archive's entry order.
  assert.deepEqual([...entries.keys()], ENTRY_NAMES);
  assert.equal(archive.entryCount, ENTRY_NAMES.length);
  assert.equal(archive.centralOffset + archive.centralSize, archive.eocd);
  assert.equal(archive.eocd + 22, bytes.length);

  for (const entry of entries.values()) {
    assert.equal(entry.method, 0);
    assert.equal(entry.flags, 0x0800);
    assert.equal(entry.compressedSize, entry.uncompressedSize);
    assert.equal(entry.dosDate, 0x5c21);
    assert.equal(entry.dosTime, 0);
  }

  assert.ok(!entries.has('xl/sharedStrings.xml'), 'inline strings must avoid sharedStrings.xml');
});

test('package parts declare the correct content types, relationships and workbook', async () => {
  const { entries } = await loadWorkbook({
    roundMeta: { teamSize: 1, allowNote: false, topics: ['موضوع'] },
    bookings: {},
  });

  const contentTypes = entries.get('[Content_Types].xml').text;
  assert.match(
    contentTypes,
    /<Default Extension="rels" ContentType="application\/vnd\.openxmlformats-package\.relationships\+xml"\/>/,
  );
  assert.match(contentTypes, /<Default Extension="xml" ContentType="application\/xml"\/>/);
  assert.match(
    contentTypes,
    /<Override PartName="\/xl\/workbook\.xml" ContentType="application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\.main\+xml"\/>/,
  );
  assert.match(
    contentTypes,
    /<Override PartName="\/xl\/worksheets\/sheet1\.xml" ContentType="application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.worksheet\+xml"\/>/,
  );
  assert.match(
    contentTypes,
    /<Override PartName="\/xl\/styles\.xml" ContentType="application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.styles\+xml"\/>/,
  );

  const rootRels = entries.get('_rels/.rels').text;
  assert.match(
    rootRels,
    /<Relationship Id="rId1" Type="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\/officeDocument" Target="xl\/workbook\.xml"\/>/,
  );

  const workbook = entries.get('xl/workbook.xml').text;
  assert.match(workbook, /<workbookView rightToLeft="1"\/>/);
  assert.match(workbook, /<sheet name="سجل الحجوزات" sheetId="1" r:id="rId1"\/>/);

  const workbookRels = entries.get('xl/_rels/workbook.xml.rels').text;
  assert.match(
    workbookRels,
    /<Relationship Id="rId1" Type="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\/worksheet" Target="worksheets\/sheet1\.xml"\/>/,
  );
  assert.match(
    workbookRels,
    /<Relationship Id="rId2" Type="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\/styles" Target="styles\.xml"\/>/,
  );
});

test('worksheet keeps strict OOXML child order, RTL view, frozen header and landscape print setup', async () => {
  const { entries } = await loadWorkbook({
    roundMeta: { title: 'جولة', teamSize: 3, allowNote: true, topics: ['موضوع أول', 'موضوع ثان'] },
    bookings: {},
  });

  const sheetXml = entries.get('xl/worksheets/sheet1.xml').text;

  // Strict child order required by the OOXML worksheet schema.
  assert.deepEqual(topLevelWorksheetElements(sheetXml), [
    'sheetPr',
    'sheetViews',
    'cols',
    'sheetData',
    'autoFilter',
    'mergeCells',
    'pageMargins',
    'pageSetup',
  ]);

  const order = ['<sheetPr', '<sheetViews', '<cols>', '<sheetData>', '<autoFilter', '<mergeCells', '<pageMargins', '<pageSetup'].map(
    (tag) => sheetXml.indexOf(tag),
  );
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(order[i] > order[i - 1], 'worksheet tags must keep strict ascending order');
  }
  assert.ok(order.every((index) => index >= 0));

  assert.match(sheetXml, /<sheetPr><pageSetUpPr fitToPage="1"\/><\/sheetPr>/);

  const sheetView = /<sheetView\b([^>]*)>/.exec(sheetXml);
  assert.ok(sheetView, 'sheetView is missing');
  assert.equal(getAttr(sheetView[1], 'rightToLeft'), '1');
  assert.equal(getAttr(sheetView[1], 'workbookViewId'), '0');

  const pane = /<pane\b([^>]*)\/>/.exec(sheetXml);
  assert.ok(pane, 'frozen pane is missing');
  assert.equal(getAttr(pane[1], 'ySplit'), '4');
  assert.equal(getAttr(pane[1], 'topLeftCell'), 'A5');
  assert.equal(getAttr(pane[1], 'activePane'), 'bottomLeft');
  assert.equal(getAttr(pane[1], 'state'), 'frozen');

  const selection = /<selection\b([^>]*)\/>/.exec(sheetXml);
  assert.ok(selection, 'selection is missing');
  assert.equal(getAttr(selection[1], 'pane'), 'bottomLeft');
  assert.equal(getAttr(selection[1], 'activeCell'), 'A5');
  assert.equal(getAttr(selection[1], 'sqref'), 'A5');

  const pageSetup = /<pageSetup\b([^>]*)\/>/.exec(sheetXml);
  assert.ok(pageSetup, 'pageSetup is missing');
  assert.equal(getAttr(pageSetup[1], 'paperSize'), '9');
  assert.equal(getAttr(pageSetup[1], 'orientation'), 'landscape');
  assert.equal(getAttr(pageSetup[1], 'fitToWidth'), '1');
  assert.equal(getAttr(pageSetup[1], 'fitToHeight'), '0');

  const pageMargins = /<pageMargins\b([^>]*)\/>/.exec(sheetXml);
  assert.ok(pageMargins, 'pageMargins is missing');
  assert.equal(getAttr(pageMargins[1], 'left'), '0.25');
  assert.equal(getAttr(pageMargins[1], 'right'), '0.25');
  assert.equal(getAttr(pageMargins[1], 'top'), '0.5');
  assert.equal(getAttr(pageMargins[1], 'bottom'), '0.5');
  assert.equal(getAttr(pageMargins[1], 'header'), '0.3');
  assert.equal(getAttr(pageMargins[1], 'footer'), '0.3');
});

test('styles.xml keeps none at fill index 0, gray125 at index 1, then custom solid fills', async () => {
  const { entries } = await loadWorkbook({
    roundMeta: { teamSize: 1, allowNote: false, topics: [] },
    bookings: {},
  });
  const stylesXml = entries.get('xl/styles.xml').text;

  const fonts = styleSection(stylesXml, 'fonts');
  assert.equal(Number(getAttr(fonts.attributes, 'count')), 7);
  assert.equal([...fonts.inner.matchAll(/<font>/g)].length, 7);

  const fills = styleSection(stylesXml, 'fills');
  assert.equal(Number(getAttr(fills.attributes, 'count')), 5);
  const fillList = [...fills.inner.matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map((match) => match[1]);
  assert.equal(fillList.length, 5);

  assert.match(fillList[0], /^<patternFill patternType="none"\/>$/);
  assert.match(fillList[1], /^<patternFill patternType="gray125"\/>$/);

  for (const customFill of fillList.slice(2)) {
    assert.match(customFill, /<patternFill patternType="solid">/);
  }
  assert.match(fillList[2], /<fgColor rgb="FF1F4E78"\/>/);
  assert.match(fillList[2], /<bgColor indexed="64"\/>/);
  assert.match(fillList[3], /<fgColor rgb="FFC6EFCE"\/>/);
  assert.match(fillList[3], /<bgColor indexed="64"\/>/);
  assert.match(fillList[4], /<fgColor rgb="FFFFEB9C"\/>/);
  assert.match(fillList[4], /<bgColor indexed="64"\/>/);

  const borders = styleSection(stylesXml, 'borders');
  assert.equal(Number(getAttr(borders.attributes, 'count')), 2);
  assert.equal([...borders.inner.matchAll(/<border>/g)].length, 2);

  const cellXfs = styleSection(stylesXml, 'cellXfs');
  assert.equal(Number(getAttr(cellXfs.attributes, 'count')), 9);
  const xfs = [...cellXfs.inner.matchAll(/<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g)];
  assert.equal(xfs.length, 9);

  // Style 0 = default, 1..3 = metadata rows, 4 = header, 5 = right text, 6 = centered data.
  assert.equal(getAttr(xfs[0][1], 'fontId'), '0');
  assert.equal(getAttr(xfs[4][1], 'fontId'), '4');
  assert.equal(getAttr(xfs[4][1], 'fillId'), '2');
  assert.equal(getAttr(xfs[4][1], 'borderId'), '1');
  assert.match(xfs[4][2], /horizontal="center"/);
  assert.match(xfs[5][2], /horizontal="right"/);
  assert.match(xfs[5][2], /readingOrder="2"/);

  // Style 7 = booked (green fill 3), style 8 = available (amber fill 4).
  assert.equal(getAttr(xfs[7][1], 'fontId'), '5');
  assert.equal(getAttr(xfs[7][1], 'fillId'), '3');
  assert.equal(getAttr(xfs[7][1], 'borderId'), '1');
  assert.match(xfs[7][2], /readingOrder="2"/);

  assert.equal(getAttr(xfs[8][1], 'fontId'), '6');
  assert.equal(getAttr(xfs[8][1], 'fillId'), '4');
  assert.equal(getAttr(xfs[8][1], 'borderId'), '1');
  assert.match(xfs[8][2], /readingOrder="2"/);

  const cellStyles = styleSection(stylesXml, 'cellStyles');
  assert.match(cellStyles.inner, /<cellStyle name="Normal" xfId="0" builtinId="0"\/>/);
});

// ---------------------------------------------------------------------------
// Dynamic columns and styling tests
// ---------------------------------------------------------------------------

test('supports every teamSize from 1 to 6 with optional note columns, widths and merges', async () => {
  for (const teamSize of [1, 2, 3, 4, 5, 6]) {
    for (const allowNote of [false, true]) {
      const label = `teamSize=${teamSize}, allowNote=${allowNote}`;
      const topics = ['موضوع ألف', 'موضوع باء'];
      const students = Array.from({ length: teamSize }, (_, index) => `طالب ${index + 1} كامل`);
      const bookedAt = localIso(2026, 11, 31, 18, 5);

      const { entries } = await loadWorkbook({
        roundMeta: {
          title: 'جولة اختبار',
          course: 'مادة الاختبار',
          teamSize,
          allowNote,
          noteRequired: false,
          topics,
        },
        bookings: {
          topic_1: {
            students,
            note: allowNote ? 'شعبة ب' : 'ملاحظة مخفية',
            bookedAt,
          },
        },
      });

      const sheetXml = entries.get('xl/worksheets/sheet1.xml').text;
      const rows = parseRows(sheetXml);

      const expectedHeaders = [
        'ت',
        'عنوان البحث',
        ...Array.from({ length: teamSize }, (_, index) => `الطالب ${index + 1}`),
        ...(allowNote ? ['الملاحظة / الشعبة'] : []),
        'الحالة',
        'وقت الحجز',
      ];

      const columnCount = expectedHeaders.length;
      const lastColumn = columnLetter(columnCount);

      const headerCells = cellsForRow(rows, 4);
      assert.deepEqual(headerCells.map((cell) => cell.value), expectedHeaders, `${label}: headers`);
      assert.deepEqual(
        headerCells.map((cell) => cell.ref),
        expectedHeaders.map((_, index) => `${columnLetter(index + 1)}4`),
        `${label}: header cell refs`,
      );
      assert.ok(headerCells.every((cell) => cell.style === 4), `${label}: header style`);

      assert.equal(rows.size, 4 + topics.length, `${label}: row count`);

      const expectedWidths = [
        6,
        42,
        ...Array.from({ length: teamSize }, () => 22),
        ...(allowNote ? [24] : []),
        13,
        18,
      ];
      const columns = columnDefinitions(sheetXml);
      assert.equal(columns.length, columnCount, `${label}: column definitions count`);
      columns.forEach((column, index) => {
        assert.equal(column.min, index + 1, `${label}: col min ${index + 1}`);
        assert.equal(column.max, index + 1, `${label}: col max ${index + 1}`);
        assert.equal(column.width, expectedWidths[index], `${label}: col width ${index + 1}`);
        assert.equal(column.customWidth, '1', `${label}: customWidth ${index + 1}`);
      });

      assert.match(sheetXml, new RegExp(`<autoFilter ref="A4:${lastColumn}6"\\/>`), `${label}: autoFilter`);
      assert.deepEqual(
        mergeRefs(sheetXml),
        [`A1:${lastColumn}1`, `A2:${lastColumn}2`, `A3:${lastColumn}3`],
        `${label}: merged metadata ranges`,
      );

      const bookedCells = cellsForRow(rows, 5);
      assert.equal(bookedCells.length, columnCount, `${label}: booked row cell count`);
      assert.deepEqual(
        bookedCells.slice(0, 2 + teamSize).map((cell) => cell.value),
        [1, topics[0], ...students],
        `${label}: booked row leading cells`,
      );
      assert.equal(bookedCells[0].type, null, `${label}: sequence must be numeric`);
      assert.equal(bookedCells[0].style, 6, `${label}: sequence style`);

      const statusCell = bookedCells[columnCount - 2];
      const timeCell = bookedCells[columnCount - 1];
      assert.equal(statusCell.value, 'محجوز', `${label}: booked status`);
      assert.equal(statusCell.type, 'inlineStr');
      assert.equal(statusCell.style, 7, `${label}: booked style`);
      assert.equal(timeCell.value, formatTimeLatin(bookedAt), `${label}: booked time`);
      assert.equal(timeCell.style, 6, `${label}: time style`);

      if (allowNote) {
        const noteCell = bookedCells[columnCount - 3];
        assert.equal(noteCell.value, 'شعبة ب', `${label}: note value`);
        assert.equal(noteCell.style, 5, `${label}: note style`);
        assert.ok(expectedHeaders.includes('الملاحظة / الشعبة'));
      } else {
        assert.ok(!expectedHeaders.includes('الملاحظة / الشعبة'), `${label}: note header hidden`);
        assert.ok(!sheetXml.includes('الملاحظة / الشعبة'), `${label}: note header text hidden`);
        assert.ok(!sheetXml.includes('ملاحظة مخفية'), `${label}: note value hidden`);
      }

      const availableCells = cellsForRow(rows, 6);
      assert.equal(availableCells.length, columnCount, `${label}: available row cell count`);
      assert.equal(availableCells[0].value, 2, `${label}: available sequence`);
      assert.equal(availableCells[1].value, topics[1], `${label}: available topic`);

      for (let index = 0; index < availableCells.length; index += 1) {
        const isStatus = index === columnCount - 2;
        const isTime = index === columnCount - 1;
        const cell = availableCells[index];
        if (isStatus) {
          assert.equal(cell.value, 'متاح', `${label}: available status`);
          assert.equal(cell.style, 8, `${label}: available style`);
        } else if (isTime) {
          assert.equal(cell.value, null, `${label}: available time must be empty`);
        } else if (index >= 2) {
          assert.equal(cell.value, null, `${label}: empty available data cell ${index}`);
        }
      }
    }
  }
});

test('renders metadata rows, booked/available statuses, notes and Latin timestamps', async () => {
  const timeOne = localIso(2026, 11, 31, 18, 5, 59);
  const timeTwo = localIso(2026, 0, 5, 7, 9, 0);

  const { entries } = await loadWorkbook({
    roundMeta: {
      title: 'بحوث الفصل الأول',
      course: 'هندسة البرمجيات',
      teamSize: 3,
      allowNote: true,
      noteRequired: false,
      topics: ['موضوع أول', 'موضوع ثان', 'موضوع ثالث', 'موضوع رابع'],
    },
    bookings: {
      topic_1: {
        students: ['أحمد علي', 'سارة محمد', 'ليث حسن'],
        note: 'شعبة أ',
        bookedAt: timeOne,
      },
      topic_3: {
        students: ['Ali Hassan', 'Omar Salem'],
        note: '',
        bookedAt: timeTwo,
      },
      topic_99: {
        students: ['طالب يتيم'],
        note: 'ملاحظة يتيمة',
        bookedAt: timeOne,
      },
    },
  });

  const sheetXml = entries.get('xl/worksheets/sheet1.xml').text;
  const rows = parseRows(sheetXml);
  assert.equal(rows.size, 8);
  assert.match(sheetXml, /<autoFilter ref="A4:H8"\/>/);
  assert.deepEqual(mergeRefs(sheetXml), ['A1:H1', 'A2:H2', 'A3:H3']);

  // Metadata rows: title, info and summary.
  const titleCell = cellByRef(rows, 'A1');
  assert.equal(titleCell.value, 'بحوث الفصل الأول');
  assert.equal(titleCell.style, 1);
  assert.equal(cellsForRow(rows, 1).length, 1, 'merged title row should only contain A1');

  const infoCell = cellByRef(rows, 'A2');
  assert.equal(infoCell.style, 2);
  assert.match(infoCell.value, /المادة: هندسة البرمجيات/);
  assert.match(infoCell.value, /حجم الفريق: 3/);
  assert.match(infoCell.value, /الملاحظات: اختيارية/);

  const summaryCell = cellByRef(rows, 'A3');
  assert.equal(summaryCell.style, 3);
  assert.match(summaryCell.value, /عدد المواضيع: 4/);
  assert.match(summaryCell.value, /المحجوزة: 2/);
  assert.match(summaryCell.value, /المتاحة: 2/);

  // Row 5: fully booked topic with note.
  assert.deepEqual(
    cellsForRow(rows, 5).map((cell) => cell.value),
    [1, 'موضوع أول', 'أحمد علي', 'سارة محمد', 'ليث حسن', 'شعبة أ', 'محجوز', formatTimeLatin(timeOne)],
  );
  assert.deepEqual(cellsForRow(rows, 5).map((cell) => cell.style), [6, 5, 6, 6, 6, 5, 7, 6]);
  assert.equal(cellByRef(rows, 'H5').value, '31/12/2026 18:05');

  // Row 6: available topic.
  assert.deepEqual(
    cellsForRow(rows, 6).map((cell) => cell.value),
    [2, 'موضوع ثان', null, null, null, null, 'متاح', null],
  );
  assert.equal(cellByRef(rows, 'G6').style, 8);
  assert.equal(cellByRef(rows, 'G6').value, 'متاح');

  // Row 7: booked topic with fewer students than teamSize (padded with blanks).
  assert.deepEqual(
    cellsForRow(rows, 7).map((cell) => cell.value),
    [3, 'موضوع ثالث', 'Ali Hassan', 'Omar Salem', null, null, 'محجوز', '05/01/2026 07:09'],
  );
  assert.equal(cellByRef(rows, 'G7').style, 7);

  // Row 8: available topic.
  assert.deepEqual(
    cellsForRow(rows, 8).map((cell) => cell.value),
    [4, 'موضوع رابع', null, null, null, null, 'متاح', null],
  );

  // Bookings whose topic is not part of the round must not leak into the export.
  assert.ok(!sheetXml.includes('طالب يتيم'));
  assert.ok(!sheetXml.includes('ملاحظة يتيمة'));
});

test('round metadata note policy text follows allowNote and noteRequired', async () => {
  const cases = [
    { allowNote: false, noteRequired: false, expected: 'الملاحظات: غير مفعّلة' },
    { allowNote: false, noteRequired: true, expected: 'الملاحظات: غير مفعّلة' },
    { allowNote: true, noteRequired: false, expected: 'الملاحظات: اختيارية' },
    { allowNote: true, noteRequired: true, expected: 'الملاحظات: إلزامية' },
  ];

  for (const testCase of cases) {
    const { entries } = await loadWorkbook({
      roundMeta: {
        teamSize: 1,
        allowNote: testCase.allowNote,
        noteRequired: testCase.noteRequired,
        topics: [],
      },
      bookings: {},
    });

    const rows = parseRows(entries.get('xl/worksheets/sheet1.xml').text);
    const infoText = cellByRef(rows, 'A2').value;
    assert.ok(infoText.includes(testCase.expected), `expected "${testCase.expected}" in "${infoText}"`);
  }
});

// ---------------------------------------------------------------------------
// Escaping, edge cases and error handling
// ---------------------------------------------------------------------------

test('escapes XML-sensitive characters and strips XML-illegal control characters', async () => {
  const title = 'تقرير <2026> & "الاختبار"';
  const course = "مادة 'أ' & <b>";
  const topicOne = 'استخدام <script> & "علامات"';
  const topicTwo = 'A&B < C > D';
  const topicThree = 'عنوان\u0000\u0008\u000B\u000C\u001Fمهم';
  const studentOne = 'طالب <أول> & "صديق"';
  const studentTwo = "O'Reilly & Sons";
  const note = 'ملاحظة <مهمة> & "اقتباس"';
  const bookedAt = localIso(2026, 11, 31, 18, 5);

  const { entries } = await loadWorkbook({
    roundMeta: {
      title,
      course,
      teamSize: 2,
      allowNote: true,
      topics: [topicOne, topicTwo, topicThree],
    },
    bookings: {
      topic_1: {
        students: [studentOne, studentTwo],
        note,
        bookedAt,
      },
    },
  });

  const sheetXml = entries.get('xl/worksheets/sheet1.xml').text;
  const rows = parseRows(sheetXml);

  assert.equal(cellByRef(rows, 'A1').value, title);
  assert.ok(cellByRef(rows, 'A2').value.includes(course));
  assert.equal(cellByRef(rows, 'B5').value, topicOne);
  assert.equal(cellByRef(rows, 'C5').value, studentOne);
  assert.equal(cellByRef(rows, 'D5').value, studentTwo);
  assert.equal(cellByRef(rows, 'E5').value, note);
  assert.equal(cellByRef(rows, 'F5').value, 'محجوز');
  assert.equal(cellByRef(rows, 'G5').value, formatTimeLatin(bookedAt));
  assert.equal(cellByRef(rows, 'B6').value, topicTwo);
  assert.equal(cellByRef(rows, 'B7').value, 'عنوانمهم', 'illegal XML control characters must be dropped');

  assert.ok(!sheetXml.includes('<script>'), 'raw script tag must never appear');
  assert.ok(!sheetXml.includes('<b>'), 'raw markup from metadata must never appear');
  assert.ok(!sheetXml.includes('<2026>'), 'raw markup from title must never appear');
  assert.ok(sheetXml.includes('&lt;script&gt;'));
  assert.ok(sheetXml.includes('&amp;'));
  assert.ok(sheetXml.includes('&quot;'));
  assert.ok(sheetXml.includes('&apos;'));
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(sheetXml));
});

test('handles empty topics, missing metadata and null bookings', async () => {
  const { entries } = await loadWorkbook({
    roundMeta: { teamSize: 2, allowNote: false, topics: [] },
    bookings: null,
  });

  const sheetXml = entries.get('xl/worksheets/sheet1.xml').text;
  const rows = parseRows(sheetXml);

  assert.equal(rows.size, 4, 'only metadata and header rows should exist');
  assert.equal(cellByRef(rows, 'A1').value, 'سجل حجوزات البحوث والتقارير');
  assert.ok(cellByRef(rows, 'A2').value.includes('المادة: —'));
  assert.ok(cellByRef(rows, 'A2').value.includes('حجم الفريق: 2'));
  assert.ok(cellByRef(rows, 'A3').value.includes('عدد المواضيع: 0'));
  assert.ok(cellByRef(rows, 'A3').value.includes('المحجوزة: 0'));
  assert.ok(cellByRef(rows, 'A3').value.includes('المتاحة: 0'));
  assert.deepEqual(
    cellsForRow(rows, 4).map((cell) => cell.value),
    ['ت', 'عنوان البحث', 'الطالب 1', 'الطالب 2', 'الحالة', 'وقت الحجز'],
  );
  assert.match(sheetXml, /<autoFilter ref="A4:F4"\/>/);
  assert.deepEqual(mergeRefs(sheetXml), ['A1:F1', 'A2:F2', 'A3:F3']);

  const minimal = await loadWorkbook({ roundMeta: { teamSize: 1 } });
  const minimalSheet = minimal.entries.get('xl/worksheets/sheet1.xml').text;
  const minimalRows = parseRows(minimalSheet);
  assert.equal(minimalRows.size, 4);
  assert.deepEqual(
    cellsForRow(minimalRows, 4).map((cell) => cell.value),
    ['ت', 'عنوان البحث', 'الطالب 1', 'الحالة', 'وقت الحجز'],
  );
  assert.match(minimalSheet, /<autoFilter ref="A4:E4"\/>/);
});

test('pads short teams, truncates extra students, hides notes when disabled and blanks invalid times', async () => {
  const time = localIso(2026, 2, 10, 9, 30);

  const { entries } = await loadWorkbook({
    roundMeta: {
      title: 'اختبار الحالات',
      teamSize: 2,
      allowNote: false,
      topics: ['أول', 'ثاني', 'ثالث'],
    },
    bookings: {
      topic_1: {
        students: ['أحمد علي', 'سارة محمد', 'طالب إضافي'],
        note: 'ملاحظة مخفية',
        bookedAt: 'not-a-date',
      },
      topic_2: {
        students: ['زيد أحمد'],
        note: '',
        bookedAt: time,
      },
      topic_3: 'not-a-booking',
    },
  });

  const sheetXml = entries.get('xl/worksheets/sheet1.xml').text;
  const rows = parseRows(sheetXml);
  assert.equal(rows.size, 7);

  assert.deepEqual(
    cellsForRow(rows, 5).map((cell) => cell.value),
    [1, 'أول', 'أحمد علي', 'سارة محمد', 'محجوز', null],
  );
  assert.deepEqual(cellsForRow(rows, 5).map((cell) => cell.style), [6, 5, 6, 6, 7, 6]);

  assert.deepEqual(
    cellsForRow(rows, 6).map((cell) => cell.value),
    [2, 'ثاني', 'زيد أحمد', null, 'محجوز', formatTimeLatin(time)],
  );

  assert.deepEqual(
    cellsForRow(rows, 7).map((cell) => cell.value),
    [3, 'ثالث', null, null, 'متاح', null],
  );
  assert.equal(cellByRef(rows, 'E7').style, 8);

  assert.ok(!sheetXml.includes('طالب إضافي'), 'students beyond teamSize must be truncated');
  assert.ok(!sheetXml.includes('ملاحظة مخفية'), 'notes must be hidden when allowNote is false');
  assert.ok(!sheetXml.includes('الملاحظة / الشعبة'), 'note column must be omitted entirely');
});

test('throws RangeError for invalid teamSize values', () => {
  const invalidTeamSizes = [0, 7, -1, 1.5, '3', null, undefined, Number.NaN, Number.POSITIVE_INFINITY];

  for (const teamSize of invalidTeamSizes) {
    assert.throws(
      () => generateExcelBlob({ roundMeta: { teamSize, topics: ['موضوع'] }, bookings: {} }),
      RangeError,
      `teamSize ${String(teamSize)} must be rejected`,
    );
  }

  assert.throws(() => generateExcelBlob(), RangeError);
  assert.throws(() => generateExcelBlob({ roundMeta: null, bookings: null }), RangeError);
});

test('produces deterministic archives for identical input', async () => {
  const input = {
    roundMeta: {
      title: 'اختبار الثبات',
      course: 'مادة',
      teamSize: 2,
      allowNote: true,
      noteRequired: false,
      topics: ['موضوع أول', 'موضوع ثان'],
    },
    bookings: {
      topic_1: { students: ['أحمد علي', 'سارة محمد'], note: 'شعبة أ', bookedAt: localIso(2026, 11, 31, 18, 5) },
    },
  };

  const first = new Uint8Array(await generateExcelBlob(input).arrayBuffer());
  const second = new Uint8Array(await generateExcelBlob(input).arrayBuffer());

  assert.equal(first.length, second.length);
  assert.deepEqual(first, second);
});