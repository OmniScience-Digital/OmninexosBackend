// src/helper/sheets/sheets.labels.ts
// SHEETS: finds each column by the label text in row 1, never by its letter, so inserting or moving
// columns cannot make the system write to the wrong one. A label that is missing or appears twice is
// never guessed: that column is simply not written, and the problem is reported.
import { FIELD_TAGS, ID_TAG, type FieldTag } from './sheets.config';

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const CANON = new Map<string, FieldTag | typeof ID_TAG>([
  ...FIELD_TAGS.map((t) => [norm(t), t] as [string, FieldTag]),
  [norm(ID_TAG), ID_TAG],
  [norm('Payment Terms'), 'ItemCode'], // the same column, under its clearer name
]);

/** 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function colLetter(index: number): string {
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** "Inserted by Omni-Nexos [Quote Nr]" -> "Quote Nr". Cells without Omni-Nexos and [..] are not labels. */
export function parseTag(cell: unknown): string | null {
  if (typeof cell !== 'string' || !/omni-nexos/i.test(cell)) return null;
  const m = /\[([^\]]+)\]/.exec(cell);
  return m ? m[1].trim() : null;
}

export interface ColumnMap {
  cols: Partial<Record<FieldTag, number>>; // column index (0 = A) of each usable label
  idCol: number | null;
  problems: string[];
  /** No safe way to continue: the Quote Nr label is missing/duplicated, or the ID label is duplicated. */
  fatal: boolean;
}

export function mapColumns(row1: readonly unknown[]): ColumnMap {
  const seen = new Map<string, number[]>();
  const problems: string[] = [];

  row1.forEach((cell, i) => {
    const tag = parseTag(cell);
    if (!tag) return;
    const canon = CANON.get(norm(tag));
    if (canon) seen.set(canon, [...(seen.get(canon) ?? []), i]);
    else problems.push(`Unknown label "[${tag}]" in column ${colLetter(i)} is ignored`);
  });

  const cols: Partial<Record<FieldTag, number>> = {};
  let fatal = false;
  for (const tag of FIELD_TAGS) {
    const at = seen.get(tag) ?? [];
    if (at.length === 1) cols[tag] = at[0];
    else {
      const why =
        at.length === 0
          ? `Missing label "[${tag}]": that column is not filled`
          : `Label "[${tag}]" appears in columns ${at.map(colLetter).join(', ')}: not filled (the system will not guess)`;
      problems.push(why);
      if (tag === 'Quote Nr') fatal = true;
    }
  }

  const idAt = seen.get(ID_TAG) ?? [];
  if (idAt.length > 1) {
    problems.push(`Label "[${ID_TAG}]" appears in columns ${idAt.map(colLetter).join(', ')}`);
    fatal = true;
  }
  return { cols, idCol: idAt.length === 1 ? idAt[0] : null, problems, fatal };
}
