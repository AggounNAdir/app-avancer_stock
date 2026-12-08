import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile from 'write-excel-file/browser';
import { apiFetch, fmtDA } from '../api.ts';

interface ParsedImportRow {
  _ligne: number;
  code: string;
  barcode: string;
  designation: string;
  marque: string;
  fournisseur: string;
  unite: string;
  facteur_conversion: string;
  prix_achat: string;
  prix_super_gros: string;
  prix_gros: string;
  prix_detail: string;
  prix_special: string;
  tva: string;
  stock_actuel: string;
  stock_min: string;
}

function normalizeHeader(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HEADER_ALIASES: Record<string, keyof Omit<ParsedImportRow, '_ligne'>> = {
  code: 'code',
  ref: 'code',
  reference: 'code',
  code_produit: 'code',
  code_interne: 'code',

  barcode: 'barcode',
  code_barre: 'barcode',
  code_barres: 'barcode',
  codebarre: 'barcode',
  ean: 'barcode',
  ean13: 'barcode',

  designation: 'designation',
  nom: 'designation',
  libelle: 'designation',
  produit: 'designation',
  article: 'designation',
  intitule: 'designation',

  marque: 'marque',
  brand: 'marque',
  fabricant: 'marque',

  fournisseur: 'fournisseur',
  supplier: 'fournisseur',

  unite: 'unite',
  unit: 'unite',
  conditionnement: 'unite',

  facteur_conversion: 'facteur_conversion',
  facteur: 'facteur_conversion',
  conversion: 'facteur_conversion',
  pcb: 'facteur_conversion',
  colisage: 'facteur_conversion',

  prix_achat: 'prix_achat',
  p_achat: 'prix_achat',
  pa: 'prix_achat',
  cout_achat: 'prix_achat',

  prix_super_gros: 'prix_super_gros',
  super_gros: 'prix_super_gros',
  s_gros: 'prix_super_gros',
  prix_sg: 'prix_super_gros',

  prix_gros: 'prix_gros',
  gros: 'prix_gros',

  prix_detail: 'prix_detail',
  detail: 'prix_detail',
  prix_vente: 'prix_detail',
  p_vente: 'prix_detail',
  pv: 'prix_detail',
  prix: 'prix_detail',

  prix_special: 'prix_special',
  special: 'prix_special',

  tva: 'tva',
  taux_tva: 'tva',

  stock_actuel: 'stock_actuel',
  stock: 'stock_actuel',
  qte: 'stock_actuel',
  quantite: 'stock_actuel',
  stock_initial: 'stock_actuel',

  stock_min: 'stock_min',
  min: 'stock_min',
  seuil: 'stock_min',
  stock_alerte: 'stock_min',
};

function mapRawRow(rawObj: Record<string, unknown>, rowIndex: number): ParsedImportRow {
  const mapped: ParsedImportRow = {
    _ligne: rowIndex,
    code: '',
    barcode: '',
    designation: '',
    marque: '',
    fournisseur: '',
    unite: '',
    facteur_conversion: '',
    prix_achat: '',
    prix_super_gros: '',
    prix_gros: '',
    prix_detail: '',
    prix_special: '',
    tva: '',
    stock_actuel: '',
    stock_min: '',
  };

  for (const [k, v] of Object.entries(rawObj)) {
    const norm = normalizeHeader(k);
    if (Object.prototype.hasOwnProperty.call(HEADER_ALIASES, norm)) {
      const target = HEADER_ALIASES[norm];
      mapped[target] = v === undefined || v === null ? '' : String(v).trim();
    }
  }
  return mapped;
}

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;

function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter =
    (firstLine.match(/;/g)?.length || 0) >= (firstLine.match(/,/g)?.length || 0)
      ? ';'
      : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

const TEMPLATE_HEADERS = [
  'code',
  'barcode',
  'designation',
  'marque',
  'fournisseur',
  'unite',
  'facteur_conversion',
  'prix_achat',
  'prix_super_gros',
  'prix_gros',
  'prix_detail',
  'prix_special',
  'tva',
  'stock_actuel',
  'stock_min',
];

const TEMPLATE_SAMPLE = [
  [
    'PRD-101',
    '6130001122334',
    'Huile végétale 5L',
    'Elio',
    'Cevital',
    'carton',
    4,
    2400,
    2650,
    2750,
    2900,
    2600,
    19,
    25,
    5,
  ],
  [
    '',
    '6130009988776',
    'Sucre cristallisé 1kg',
    'Skor',
    'Cevital',
    'Pcs',
    1,
    90,
    98,
    102,
    110,
    95,
    9,
    120,
    20,
  ],
];

export function ImportProduitsModal({
  token,
  onClose,
  onImported,
}: {
  token: string;
  onClose: () => void;
  onImported: (summaryMsg: string) => void;
}) {
  const [fileName, setFileName] = useState<string>('');
  const [rows, setRows] = useState<ParsedImportRow[]>([]);
  const [mode, setMode] = useState<'ignorer_doublons' | 'mettre_a_jour'>(
    'ignorer_doublons'
  );
  const [depots, setDepots] = useState<any[]>([]);
  const [depotId, setDepotId] = useState<number>(0);
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any | null>(null);

  useEffect(() => {
    apiFetch<any[]>('/api/bureau/depots', { token })
      .then((list) => {
        const actifs = Array.isArray(list) ? list.filter((d) => d.actif === 1) : [];
        setDepots(actifs);
        const princ = actifs.find((d) => d.est_principal === 1) || actifs[0];
        if (princ) setDepotId(princ.id);
      })
      .catch(() => setDepots([]));
  }, [token]);

  const downloadTemplateXlsx = async () => {
    try {
      const sheetData = [
        TEMPLATE_HEADERS.map((h) => ({ value: h, fontWeight: 'bold' as const })),
        ...TEMPLATE_SAMPLE.map((row) =>
          row.map((val) => ({ value: val }))
        ),
      ];
      await writeXlsxFile(sheetData, {
        sheet: 'Produits',
      }).toFile('modele_import_produits.xlsx');
    } catch (err) {
      setParseErr(
        err instanceof Error
          ? `Erreur lors de la génération du modèle Excel : ${err.message}`
          : 'Erreur lors de la génération du modèle Excel.'
      );
    }
  };

  const downloadTemplateCsv = () => {
    const lines = [
      TEMPLATE_HEADERS.join(';'),
      ...TEMPLATE_SAMPLE.map((row) => row.join(';')),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modele_import_produits.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (file: File | null) => {
    setParseErr(null);
    setResult(null);
    setRows([]);
    if (!file) {
      setFileName('');
      return;
    }
    setFileName(file.name);
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setParseErr('Fichier trop volumineux (maximum 10 Mo autorisé).');
      return;
    }
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.xls')) {
      setParseErr(
        'Le format binaire .xls n’est plus pris en charge pour des raisons de sécurité. Veuillez enregistrer le fichier en .xlsx ou .csv.'
      );
      return;
    }
    try {
      let matrix: unknown[][];
      if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        matrix = parseCsvText(text);
      } else {
        matrix = await readSheet(file);
      }

      if (!matrix || matrix.length < 2) {
        setParseErr('Aucune ligne de données détectée dans ce fichier.');
        return;
      }

      const headers = matrix[0].map((cell) =>
        cell === undefined || cell === null ? '' : String(cell).trim()
      );
      const dataRows = matrix.slice(1, MAX_IMPORT_ROWS + 1);
      const mapped = dataRows
        .filter((r) => r.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== ''))
        .map((r, i) => {
          const obj: Record<string, unknown> = Object.create(null);
          headers.forEach((h, colIdx) => {
            if (h) obj[h] = r[colIdx] ?? '';
          });
          return mapRawRow(obj, i + 2);
        });

      if (mapped.length === 0) {
        setParseErr('Aucune ligne de données valide détectée dans ce fichier.');
        return;
      }
      if (matrix.length - 1 > MAX_IMPORT_ROWS) {
        setParseErr(
          `Attention : import limité aux ${MAX_IMPORT_ROWS} premières lignes sur ${matrix.length - 1}.`
        );
      }
      setRows(mapped);
    } catch (err) {
      setParseErr(
        err instanceof Error
          ? `Impossible de lire le fichier : ${err.message}`
          : 'Erreur de lecture du fichier Excel/CSV.'
      );
    }
  };

  const validRowsCount = rows.filter((r) => r.designation.trim() !== '').length;
  const invalidRowsCount = rows.length - validRowsCount;

  const handleConfirmImport = async () => {
    if (rows.length === 0) return;
    setSubmitting(true);
    setParseErr(null);
    try {
      const res = await apiFetch<any>('/api/bureau/produits/importer', {
        method: 'POST',
        token,
        body: JSON.stringify({ rows, mode, depot_id: depotId || undefined }),
      });
      setResult(res);
      onImported(
        `Import terminé : ${res.created} produit(s) créé(s), ${res.updated} mis à jour, ${res.skipped} ignoré(s).`
      );
    } catch (err) {
      setParseErr(
        err instanceof Error ? err.message : "Erreur lors de l'importation."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        style={{ maxWidth: 860 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>{translateStatic("📥 Importer une liste de produits (Excel / CSV)")}</h3>
          <button type="button" className="btn btn-muted" onClick={onClose}>
            {translateStatic("✕ Fermer")}</button>
        </div>

        <div
          className="card"
          style={{
            background: 'var(--sidebar)',
            padding: '10px 12px',
            marginBottom: 12,
            fontSize: 12,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div>
              <strong>{translateStatic("Colonnes reconnues :")}</strong> <code>{translateStatic("designation")}</code>{' '}
              {translateStatic("(obligatoire),")}{" "}<code>{translateStatic("code")}</code> {" "}{translateStatic("(auto si vide),")}{" "}<code>{translateStatic("barcode")}</code>,{' '}
              <code>{translateStatic("marque")}</code>, <code>{translateStatic("fournisseur")}</code>, <code>{translateStatic("unite")}</code>,{' '}
              <code>{translateStatic("facteur_conversion")}</code>, <code>{translateStatic("prix_achat")}</code>,{' '}
              <code>{translateStatic("prix_super_gros")}</code>, <code>{translateStatic("prix_gros")}</code>,{' '}
              <code>{translateStatic("prix_detail")}</code>, <code>{translateStatic("prix_special")}</code>, <code>{translateStatic("tva")}</code>,{' '}
              <code>{translateStatic("stock_actuel")}</code>, <code>{translateStatic("stock_min")}</code>.
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-muted"
                onClick={downloadTemplateXlsx}
              >
                {translateStatic("⬇ Modèle Excel (.xlsx)")}</button>
              <button
                type="button"
                className="btn btn-muted"
                onClick={downloadTemplateCsv}
              >
                {translateStatic("⬇ Modèle CSV")}</button>
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: depots.length > 0 ? '1fr 220px 210px' : '1fr 240px',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <div className="form-field">
            <label>{translateStatic("Fichier Excel (.xlsx) ou CSV (.csv)")}</label>
            <input
              type="file"
              accept=".xlsx,.csv"
              className="input"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            />
            {fileName && (
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                {translateStatic("Fichier sélectionné :")}{" "}<strong>{fileName}</strong>
              </span>
            )}
          </div>

          <div className="form-field">
            <label>{translateStatic("Si le code ou code-barres existe déjà")}</label>
            <select
              className="select"
              value={mode}
              onChange={(e) =>
                setMode(e.target.value as 'ignorer_doublons' | 'mettre_a_jour')
              }
            >
              <option value="ignorer_doublons">{translateStatic("Ignorer les doublons")}</option>
              <option value="mettre_a_jour">{translateStatic("Mettre à jour les existants")}</option>
            </select>
          </div>

          {depots.length > 0 && (
            <div className="form-field">
              <label>{translateStatic("Dépôt du stock initial")}</label>
              <select
                className="select"
                value={depotId}
                onChange={(e) => setDepotId(Number(e.target.value))}
              >
                {depots.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {parseErr && <div className="alert-box alert-error">{parseErr}</div>}

        {rows.length > 0 && !result && (
          <>
            <div
              style={{
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
                marginBottom: 8,
                alignItems: 'center',
              }}
            >
              <span className="badge badge-blue">
                {rows.length} {" "}{translateStatic("ligne(s) lue(s)")}</span>
              <span className="badge badge-green">
                {validRowsCount} {" "}{translateStatic("prête(s) à importer")}</span>
              {invalidRowsCount > 0 && (
                <span className="badge badge-orange">
                  {invalidRowsCount} {" "}{translateStatic("sans désignation (seront ignorées)")}</span>
              )}
            </div>

            <div className="table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Ligne")}</th>
                    <th>{translateStatic("Code")}</th>
                    <th>{translateStatic("Code-barres")}</th>
                    <th>{translateStatic("Désignation")}</th>
                    <th>{translateStatic("Marque")}</th>
                    <th>{translateStatic("Unité")}</th>
                    <th>{translateStatic("P. Achat")}</th>
                    <th>{translateStatic("P. Détail")}</th>
                    <th>{translateStatic("Stock")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 20).map((r, idx) => (
                    <tr key={idx}>
                      <td>{r._ligne}</td>
                      <td>{r.code || '(auto)'}</td>
                      <td>{r.barcode || '—'}</td>
                      <td
                        style={{
                          fontWeight: 600,
                          color: r.designation ? 'var(--text)' : 'var(--red)',
                        }}
                      >
                        {r.designation || '⚠ Manquant'}
                      </td>
                      <td>{r.marque || '—'}</td>
                      <td>{r.unite || 'Pcs'}</td>
                      <td>{r.prix_achat ? fmtDA(Number(r.prix_achat)) : '—'}</td>
                      <td>
                        {r.prix_detail ? fmtDA(Number(r.prix_detail)) : '(auto)'}
                      </td>
                      <td>{r.stock_actuel || '0'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 20 && (
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
                {translateStatic("Aperçu limité aux 20 premières lignes sur")}{" "}{rows.length}.
              </div>
            )}
          </>
        )}

        {result && (
          <div className="alert-box alert-success" style={{ marginTop: 8 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              {translateStatic("✅ Importation effectuée")}</div>
            <div>
              {translateStatic("Créés :")}{" "}<strong>{result.created}</strong> {" "}{translateStatic("· Mis à jour :")}{' '}
              <strong>{result.updated}</strong> {" "}{translateStatic("· Ignorés :")}{' '}
              <strong>{result.skipped}</strong>
            </div>
            {Array.isArray(result.errors) && result.errors.length > 0 && (
              <ul style={{ margin: '6px 0 0 16px', padding: 0, fontSize: 11 }}>
                {result.errors.slice(0, 10).map((e: any, i: number) => (
                  <li key={i}>
                    {translateStatic("Ligne")}{" "}{e.ligne} : {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            marginTop: 14,
          }}
        >
          <button type="button" className="btn btn-muted" onClick={onClose}>
            {translateStatic("Fermer")}</button>
          {!result && (
            <button
              type="button"
              className="btn btn-green"
              disabled={submitting || validRowsCount === 0}
              onClick={handleConfirmImport}
            >
              {submitting
                ? 'Importation en cours...'
                : `📥 Importer ${validRowsCount} produit(s)`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
