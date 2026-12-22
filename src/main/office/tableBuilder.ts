import fs from 'node:fs';
import path from 'node:path';

export interface OfficeCell {
  value: string | number;
  formula?: string;
}

export interface OfficeTableInput {
  outputPath: string;
  sheetName?: string;
  headers: string[];
  rows: Array<Array<string | number | OfficeCell>>;
}

export interface OfficeTableReadback {
  headers: string[];
  rows: string[][];
  formulas: string[];
}

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIdx: number): string {
  let n = colIdx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Minimal deterministic STORED-method ZIP builder (zero dependencies).
 * Produces valid OOXML `.xlsx` archives readable by Excel, LibreOffice, and openpyxl.
 */
function buildStoredZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    localChunks.push(local, file.data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralChunks.push(central);

    offset += local.length + size;
  }

  const centralBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralBuf, eocd]);
}

function readZipEntry(zip: Buffer, targetName: string): Buffer | null {
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const compMethod = zip.readUInt16LE(offset + 8);
    const compSize = zip.readUInt32LE(offset + 18);
    const nameLen = zip.readUInt16LE(offset + 26);
    const extraLen = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (name === targetName && compMethod === 0) {
      return zip.subarray(dataStart, dataEnd);
    }
    offset = dataEnd;
  }
  return null;
}

/**
 * Create a real OOXML `.xlsx` workbook with headers, numeric/text cells, and formulas.
 * Verifies the file by reading back `xl/worksheets/sheet1.xml` directly from the archive.
 */
export function createXlsxWorkbook(input: OfficeTableInput): {
  outputPath: string;
  sizeBytes: number;
  readback: OfficeTableReadback;
} {
  const sheetName = (input.sheetName ?? 'Sheet1').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet1';
  const rowXml: string[] = [];

  // Row 1: headers
  const headerCells = input.headers.map(
    (h, c) => `<c r="${colLetter(c)}1" t="inlineStr"><is><t>${xmlEscape(h)}</t></is></c>`,
  );
  rowXml.push(`<row r="1">${headerCells.join('')}</row>`);

  // Data rows
  input.rows.forEach((row, rIdx) => {
    const excelRow = rIdx + 2;
    const cells = row.map((raw, cIdx) => {
      const ref = `${colLetter(cIdx)}${excelRow}`;
      if (typeof raw === 'number') {
        return `<c r="${ref}"><v>${raw}</v></c>`;
      }
      if (typeof raw === 'object' && raw !== null) {
        if (raw.formula) {
          const cleanFormula = raw.formula.replace(/^=/, '');
          const cached = typeof raw.value === 'number' ? `<v>${raw.value}</v>` : '';
          return `<c r="${ref}"><f>${xmlEscape(cleanFormula)}</f>${cached}</c>`;
        }
        if (typeof raw.value === 'number') {
          return `<c r="${ref}"><v>${raw.value}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(raw.value))}</t></is></c>`;
      }
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(raw))}</t></is></c>`;
    });
    rowXml.push(`<row r="${excelRow}">${cells.join('')}</row>`);
  });

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml.join('')}</sheetData>
</worksheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const zipBuf = buildStoredZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRels, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml, 'utf8') },
  ]);

  const absPath = path.resolve(input.outputPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, zipBuf);

  return {
    outputPath: absPath,
    sizeBytes: zipBuf.length,
    readback: readBackXlsx(absPath),
  };
}

export function readBackXlsx(filePath: string): OfficeTableReadback {
  const zip = fs.readFileSync(filePath);
  const sheetBuf = readZipEntry(zip, 'xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    throw new Error('Invalid xlsx archive: missing xl/worksheets/sheet1.xml');
  }
  const xml = sheetBuf.toString('utf8');
  const formulas = [...xml.matchAll(/<f>([^<]+)<\/f>/g)].map((m) => `=${m[1]}`);
  const rowMatches = [...xml.matchAll(/<row r="\d+">([\s\S]*?)<\/row>/g)];
  const parsedRows: string[][] = [];

  for (const rm of rowMatches) {
    const inner = rm[1] ?? '';
    const cells: string[] = [];
    for (const cm of inner.matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/g)) {
      const body = cm[1] ?? '';
      const fMatch = body.match(/<f>([^<]+)<\/f>/);
      const tMatch = body.match(/<t>([^<]*)<\/t>/);
      const vMatch = body.match(/<v>([^<]*)<\/v>/);
      if (fMatch?.[1]) cells.push(`=${fMatch[1]}${vMatch?.[1] ? ` (${vMatch[1]})` : ''}`);
      else if (tMatch?.[1] !== undefined) cells.push(tMatch[1]);
      else if (vMatch?.[1] !== undefined) cells.push(vMatch[1]);
      else cells.push('');
    }
    parsedRows.push(cells);
  }

  return {
    headers: parsedRows[0] ?? [],
    rows: parsedRows.slice(1),
    formulas,
  };
}

/**
 * Draft-only writer helper for emails/messages/notes.
 * Never sends any message; returns a formatted draft for explicit human review.
 */
export function buildWriterDraft(req: {
  purpose: string;
  recipient?: string;
  language: 'en' | 'hi' | 'hinglish';
  tone?: 'polite' | 'formal' | 'casual';
}): { subject: string; body: string; sendBlocked: true } {
  const tone = req.tone ?? 'polite';
  const greeting =
    req.language === 'hi'
      ? req.recipient
        ? `नमस्ते ${req.recipient},`
        : 'नमस्ते,'
      : req.language === 'hinglish'
        ? req.recipient
          ? `Namaste ${req.recipient},`
          : 'Hello,'
        : req.recipient
          ? `Hi ${req.recipient},`
          : 'Hello,';

  const bodyCore =
    req.language === 'hi'
      ? `यह संदेश "${req.purpose}" के संदर्भ में है। कृपया सुविधा अनुसार बताएं।`
      : req.language === 'hinglish'
        ? `Main "${req.purpose}" ke baare mein baat karna chahta tha. Please apne convenient time pe batayein.`
        : `I am writing regarding ${req.purpose}. Please let me know what works best for you.`;

  const signOff =
    req.language === 'hi'
      ? tone === 'formal'
        ? 'सादर,'
        : 'धन्यवाद,'
      : req.language === 'hinglish'
        ? 'Shukriya,'
        : tone === 'formal'
          ? 'Best regards,'
          : 'Thanks,';

  return {
    subject: req.purpose.slice(0, 80),
    body: `${greeting}\n\n${bodyCore}\n\n${signOff}`,
    sendBlocked: true,
  };
}
