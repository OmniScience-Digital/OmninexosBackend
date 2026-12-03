// src/helper/sheets/sheets.plan.ts
// SHEETS: works out which cells to write for one quote. Only labelled columns, only cells whose value
// really differs, and never a blank over an existing value.
import { FIELD_TAGS, ID_TAG, type FieldTag } from './sheets.config';
import type { ColumnMap } from './sheets.labels';
import { cellText } from './sheets.rows';
import { dateSerial, type CellValue } from './sheets.values';

export interface CellWrite {
  row: number; // 1-based
  col: number; // 0-based
  field: FieldTag | typeof ID_TAG;
  value: string | number;
  kind: 'text' | 'date' | 'number';
  from: string; // what the cell holds now, for the log
}

const kindOf = (tag: FieldTag): CellWrite['kind'] =>
  tag === 'Quote Expirey' ? 'date' : tag === 'Quote Total' ? 'number' : 'text';

function same(kind: CellWrite['kind'], current: CellValue, value: string | number): boolean {
  if (kind === 'text') return cellText(current) === String(value);
  if (kind === 'number') return cellText(current) !== '' && Number(current) === value;
  return typeof current === 'number'
    ? current === dateSerial(String(value))
    : cellText(current) === String(value);
}

export function planWrites(a: {
  rowNumber: number;
  current: readonly CellValue[];
  map: Pick<ColumnMap, 'cols' | 'idCol'>;
  quoteId: string;
  desired: Partial<Record<FieldTag, string | number>>;
  allowedBusinessUnits?: readonly string[] | null; // the sheet's dropdown, when it has one
  /** True for a freshly inserted row: labelled cells with nothing new are cleared, so the copied quote's values do not stay. */
  clearMissing?: boolean;
}): { writes: CellWrite[]; skipped: string[] } {
  const writes: CellWrite[] = [];
  const skipped: string[] = [];

  for (const tag of FIELD_TAGS) {
    const col = a.map.cols[tag];
    const value = a.desired[tag];
    if (col === undefined) continue;
    if (value === undefined) {
      if (a.clearMissing && cellText(a.current[col]) !== '') {
        writes.push({
          row: a.rowNumber,
          col,
          field: tag,
          value: '',
          kind: 'text',
          from: cellText(a.current[col]),
        });
      }
      continue;
    }

    if (tag === 'Business Unit' && a.allowedBusinessUnits && a.allowedBusinessUnits.length > 0) {
      const ok = a.allowedBusinessUnits.find(
        (b) => b.toLowerCase() === String(value).toLowerCase()
      );
      if (!ok) {
        skipped.push(`Business Unit "${value}" is not in the sheet's dropdown, left alone`);
        continue;
      }
      if (!same('text', a.current[col], ok)) {
        writes.push({
          row: a.rowNumber,
          col,
          field: tag,
          value: ok,
          kind: 'text',
          from: cellText(a.current[col]),
        });
      }
      continue;
    }

    const kind = kindOf(tag);
    if (!same(kind, a.current[col], value)) {
      writes.push({
        row: a.rowNumber,
        col,
        field: tag,
        value,
        kind,
        from: cellText(a.current[col]),
      });
    }
  }

  if (a.map.idCol !== null && cellText(a.current[a.map.idCol]) !== a.quoteId) {
    writes.push({
      row: a.rowNumber,
      col: a.map.idCol,
      field: ID_TAG,
      value: a.quoteId,
      kind: 'text',
      from: cellText(a.current[a.map.idCol]),
    });
  }
  return { writes, skipped };
}
