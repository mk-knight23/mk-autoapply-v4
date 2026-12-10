import { describe, it, expect } from 'vitest';
import { parseCsv, parseCsvWithHeader } from '@/core/import/csv';

describe('parseCsv', () => {
  it('keeps commas inside quoted fields intact', () => {
    // This is the exact shape V2 writes for red_qualification_blocker reasons.
    const text =
      'timestamp,platform,job_id,reason\n' +
      '2026-12-06T00:10:19,ziprecruiter,99,"red_qualification_blocker: NEEDS_WORK_AUTHORIZATION, LOCATION_MISMATCH"\n';
    const rows = parseCsv(text);
    expect(rows).toHaveLength(2);
    expect(rows[1][3]).toBe('red_qualification_blocker: NEEDS_WORK_AUTHORIZATION, LOCATION_MISMATCH');
  });

  it('unescapes doubled quotes', () => {
    const rows = parseCsv('a,b\n"he said ""hi""",2\n');
    expect(rows[1][0]).toBe('he said "hi"');
    expect(rows[1][1]).toBe('2');
  });

  it('handles CRLF and a trailing newline without inventing a row', () => {
    const rows = parseCsv('a,b\r\n1,2\r\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('preserves empty fields between separators', () => {
    const rows = parseCsv('a,b,c\n1,,3\n');
    expect(rows[1]).toEqual(['1', '', '3']);
  });

  it('tolerates a UTF-8 BOM', () => {
    const rows = parseCsv('\uFEFFtimestamp,platform\n1,x\n');
    expect(rows[0][0]).toBe('timestamp');
  });

  it('maps headers to columns without dropping unknown keys', () => {
    const table = parseCsvWithHeader('a,b,extra\n1,2,3\n');
    expect(table.headers).toEqual(['a', 'b', 'extra']);
    expect(table.rows[0]).toEqual({ a: '1', b: '2', extra: '3' });
  });

  it('fills missing trailing columns with empty strings', () => {
    const table = parseCsvWithHeader('a,b,c\n1,2\n');
    expect(table.rows[0]).toEqual({ a: '1', b: '2', c: '' });
  });
});
