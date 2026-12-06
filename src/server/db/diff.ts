import crypto from 'node:crypto';

export interface TableData {
  columns: string[];
  rows: unknown[][];
}

export interface DiffTable {
  /** Lignes nouvelles ou modifiées depuis la dernière validation. */
  upserts: unknown[][];
  /** Clés primaires (en texte) des lignes supprimées. */
  deletes: string[];
  /** Empreintes de l'état courant (clé primaire -> hash de la ligne). */
  hashes: Map<string, string>;
  /** Doublons de clé primaire rencontrés en mémoire (anomalie : la dernière occurrence l'emporte). */
  doublons: number;
}

export function hashLigne(row: unknown[]): string {
  return crypto.createHash('sha1').update(JSON.stringify(row)).digest('hex');
}

/**
 * Compare l'état en mémoire d'une table à l'état validé en base.
 * La clé primaire est la première colonne (id, ou prefixe pour les compteurs).
 */
export function diffTable(data: TableData, prev: Map<string, string> | undefined): DiffTable {
  const hashes = new Map<string, string>();
  const parCle = new Map<string, unknown[]>();
  let doublons = 0;
  for (const row of data.rows) {
    const k = String(row[0]);
    if (parCle.has(k)) doublons++;
    parCle.set(k, row);
  }
  const upserts: unknown[][] = [];
  for (const [k, row] of parCle) {
    const h = hashLigne(row);
    hashes.set(k, h);
    if (!prev || prev.get(k) !== h) upserts.push(row);
  }
  const deletes: string[] = [];
  if (prev) {
    for (const k of prev.keys()) if (!hashes.has(k)) deletes.push(k);
  }
  return { upserts, deletes, hashes, doublons };
}

export function diffEstVide(d: DiffTable): boolean {
  return d.upserts.length === 0 && d.deletes.length === 0;
}
