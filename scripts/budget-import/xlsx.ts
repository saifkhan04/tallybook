import { unzipSync } from 'fflate';

/** A cell's value: text, a number, a true/false, or null for an empty cell. */
export type CellValue = string | number | boolean | null;

/** One row of a sheet, keyed by the header in its first row. Empty cells are null. */
export type SheetRow = Record<string, CellValue>;

/**
 * A small `.xlsx` reader for Budget's export: it returns every sheet as rows
 * keyed by the header row. It handles inline and shared strings, numbers,
 * booleans, and empty cells left out of the file (columns are placed by each
 * cell's reference, such as `C7`, never by position). Formulas, dates and
 * styles aren't needed and aren't read.
 */
export function readXlsx(file: Uint8Array): Map<string, SheetRow[]> {
  const files = unzipSync(file);
  const text = (path: string) => {
    const bytes = files[path];
    if (!bytes) throw new Error(`Not a valid .xlsx file: ${path} is missing`);
    return new TextDecoder().decode(bytes);
  };

  const sharedStrings = files['xl/sharedStrings.xml'] ? readSharedStrings(text('xl/sharedStrings.xml')) : [];
  const targets = new Map(
    [...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => [
      attribute(m[1]!, 'Id'),
      attribute(m[1]!, 'Target'),
    ]),
  );

  const sheets = new Map<string, SheetRow[]>();
  for (const m of text('xl/workbook.xml').matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = decodeXml(attribute(m[1]!, 'name') ?? '');
    const target = targets.get(attribute(m[1]!, 'r:id'));
    if (!target) throw new Error(`Sheet ${name} has no file`);
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    sheets.set(name, toRows(readCells(text(path), sharedStrings)));
  }
  return sheets;
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name.replace(':', '\\:')}="([^"]*)"`).exec(attributes);
  return match?.[1];
}

/** Decodes the five XML entities and numeric character references. */
export function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity: string) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity]!;
  });
}

/** All the text runs (`<t>`) inside an element, joined. */
const joinText = (xml: string) =>
  [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map((m) => decodeXml(m[1] ?? '')).join('');

function readSharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => joinText(m[1] ?? ''));
}

/** "C7" → column index 2. */
export function columnIndex(reference: string): number {
  const letters = /^[A-Z]+/.exec(reference)?.[0];
  if (!letters) throw new Error(`Bad cell reference ${reference}`);
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/** Each row as a sparse array of cell values by column index. */
function readCells(xml: string, sharedStrings: string[]): CellValue[][] {
  const rows: CellValue[][] = [];
  for (const row of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: CellValue[] = [];
    for (const cell of (row[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cell[1]!;
      const body = cell[2] ?? '';
      const reference = attribute(attributes, 'r');
      if (!reference) throw new Error('A cell has no reference');
      cells[columnIndex(reference)] = cellValue(attribute(attributes, 't'), body, sharedStrings);
    }
    rows.push(cells);
  }
  return rows;
}

function cellValue(type: string | undefined, body: string, sharedStrings: string[]): CellValue {
  if (type === 'inlineStr') return joinText(body);
  const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
  if (raw === undefined) return null;
  switch (type) {
    case 's': {
      const shared = sharedStrings[Number(raw)];
      if (shared === undefined) throw new Error(`Missing shared string ${raw}`);
      return shared;
    }
    case 'b':
      return raw === '1';
    case 'str':
    case 'e':
      return decodeXml(raw);
    default:
      return Number(raw);
  }
}

function toRows(cells: CellValue[][]): SheetRow[] {
  const [header, ...body] = cells;
  if (!header) return [];
  const names = Array.from(header, (value) => (value === null || value === undefined ? '' : String(value)));
  return body.map((row) => {
    const result: SheetRow = {};
    names.forEach((name, index) => {
      if (name !== '') result[name] = row[index] ?? null;
    });
    return result;
  });
}
