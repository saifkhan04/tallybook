import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { makeXlsx } from './testWorkbook.ts';
import { columnIndex, decodeXml, readXlsx } from './xlsx.ts';

describe('readXlsx', () => {
  it('reads every sheet as rows keyed by the header, placing cells by reference', () => {
    const file = makeXlsx({
      Records: [
        ['Name', 'Amount', 'Ignore', 'Note'],
        ['Shopping ', 9.629999999999999, false, null],
        ['Tom & Jerry <3', 1553.39, true, 'café'],
        [null, null, null, 'only a note'],
      ],
      Empty: [],
    });
    const sheets = readXlsx(file);
    expect([...sheets.keys()]).toEqual(['Records', 'Empty']);
    expect(sheets.get('Records')).toEqual([
      { Name: 'Shopping ', Amount: 9.629999999999999, Ignore: false, Note: null },
      { Name: 'Tom & Jerry <3', Amount: 1553.39, Ignore: true, Note: 'café' },
      { Name: null, Amount: null, Ignore: null, Note: 'only a note' },
    ]);
    expect(sheets.get('Empty')).toEqual([]);
  });

  it('reads shared strings and rich text runs', () => {
    const workbook = `<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    const rels = `<Relationships><Relationship Id="rId1" Target="/xl/worksheets/a.xml"/></Relationships>`;
    const shared = `<sst><si><t>Header</t></si><si><r><t>Ri</t></r><r><t xml:space="preserve">ch &amp; more</t></r></si></sst>`;
    const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData></worksheet>`;
    const file = zipSync({
      'xl/workbook.xml': strToU8(workbook),
      'xl/_rels/workbook.xml.rels': strToU8(rels),
      'xl/sharedStrings.xml': strToU8(shared),
      'xl/worksheets/a.xml': strToU8(sheet),
    });
    expect(readXlsx(file).get('S')).toEqual([{ Header: 'Rich & more' }]);
  });

  it('refuses a file that is not an .xlsx workbook', () => {
    expect(() => readXlsx(zipSync({ 'hello.txt': strToU8('hi') }))).toThrow(/Not a valid .xlsx file/);
  });
});

describe('xlsx helpers', () => {
  it('turns cell references into column indexes', () => {
    expect(columnIndex('A1')).toBe(0);
    expect(columnIndex('Z9')).toBe(25);
    expect(columnIndex('AA10')).toBe(26);
    expect(columnIndex('AZ2')).toBe(51);
  });

  it('decodes XML entities', () => {
    expect(decodeXml('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos; &#163;5 &#x20AC;')).toBe(`a & b <c> "d" 'e' £5 €`);
  });
});
