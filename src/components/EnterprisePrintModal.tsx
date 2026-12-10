import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtDA } from '../api.ts';

type PrintThemeKey = 'bleu' | 'ardoise' | 'emeraude' | 'eco_nb';

const PRINT_THEMES: Record<
  PrintThemeKey,
  {
    label: string;
    thBg: string;
    thText: string;
    thBorder: string;
    accent: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
    cardBg: string;
    cardBorder: string;
    totalBg: string;
    totalText: string;
    zebra: string;
  }
> = {
  bleu: {
    label: 'Bleu Corporate Doux',
    thBg: '#eff6ff',
    thText: '#1e3a8a',
    thBorder: '#cbd5e1',
    accent: '#2563eb',
    badgeBg: '#eff6ff',
    badgeText: '#1e40af',
    badgeBorder: '#93c5fd',
    cardBg: '#f8fafc',
    cardBorder: '#cbd5e1',
    totalBg: '#eff6ff',
    totalText: '#1e3a8a',
    zebra: '#f8fafc',
  },
  ardoise: {
    label: 'Gris Ardoise Sobre (Sage)',
    thBg: '#f1f5f9',
    thText: '#0f172a',
    thBorder: '#cbd5e1',
    accent: '#475569',
    badgeBg: '#f8fafc',
    badgeText: '#0f172a',
    badgeBorder: '#64748b',
    cardBg: '#f8fafc',
    cardBorder: '#cbd5e1',
    totalBg: '#f1f5f9',
    totalText: '#0f172a',
    zebra: '#f8fafc',
  },
  emeraude: {
    label: 'Vert Émeraude Doux',
    thBg: '#ecfdf5',
    thText: '#065f46',
    thBorder: '#cbd5e1',
    accent: '#059669',
    badgeBg: '#ecfdf5',
    badgeText: '#065f46',
    badgeBorder: '#6ee7b7',
    cardBg: '#f8fafc',
    cardBorder: '#cbd5e1',
    totalBg: '#ecfdf5',
    totalText: '#065f46',
    zebra: '#f9fafb',
  },
  eco_nb: {
    label: 'Noir & Blanc (Sans Fond)',
    thBg: '#ffffff',
    thText: '#000000',
    thBorder: '#94a3b8',
    accent: '#000000',
    badgeBg: '#ffffff',
    badgeText: '#000000',
    badgeBorder: '#000000',
    cardBg: '#ffffff',
    cardBorder: '#94a3b8',
    totalBg: '#ffffff',
    totalText: '#000000',
    zebra: '#ffffff',
  },
};

function escHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeLogoSrc(src?: string | null): string | null {
  if (!src) return null;
  const trimmed = String(src).trim();
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return null;
}

function downloadHtmlFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const UNITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
  'treize',
  'quatorze',
  'quinze',
  'seize',
  'dix-sept',
  'dix-huit',
  'dix-neuf',
];

const TENS = [
  '',
  'dix',
  'vingt',
  'trente',
  'quarante',
  'cinquante',
  'soixante',
  'soixante',
  'quatre-vingt',
  'quatre-vingt',
];

function convertBelowHundred(n: number, isEnd = true): string {
  if (n < 20) return UNITS[n];
  const d = Math.floor(n / 10);
  const u = n % 10;
  if (d === 7 || d === 9) {
    const sub = 10 + u;
    if (sub === 11 && d === 7) return 'soixante et onze';
    return `${TENS[d]}-${UNITS[sub]}`;
  }
  if (u === 0) {
    if (d === 8 && isEnd) return 'quatre-vingts';
    return TENS[d];
  }
  if (u === 1 && d !== 8) {
    return `${TENS[d]} et un`;
  }
  return `${TENS[d]}-${UNITS[u]}`;
}

function convertBelowThousand(n: number, isEnd = true): string {
  if (n === 0) return '';
  if (n < 100) return convertBelowHundred(n, isEnd);
  const c = Math.floor(n / 100);
  const rest = n % 100;
  const centLabel =
    c === 1
      ? 'cent'
      : `${UNITS[c]} cent${rest === 0 && isEnd ? 's' : ''}`;
  if (rest === 0) return centLabel;
  return `${centLabel} ${convertBelowHundred(rest, isEnd)}`;
}

function intToFrenchWords(n: number): string {
  if (n === 0) return 'zéro';
  const parts: string[] = [];
  const milliards = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const milliers = Math.floor((n % 1_000_000) / 1000);
  const reste = n % 1000;

  if (milliards > 0) {
    parts.push(
      `${convertBelowThousand(milliards, false)} milliard${milliards > 1 ? 's' : ''}`
    );
  }
  if (millions > 0) {
    parts.push(
      `${convertBelowThousand(millions, false)} million${millions > 1 ? 's' : ''}`
    );
  }
  if (milliers > 0) {
    if (milliers === 1) {
      parts.push('mille');
    } else {
      parts.push(`${convertBelowThousand(milliers, false)} mille`);
    }
  }
  if (reste > 0) {
    parts.push(convertBelowThousand(reste, true));
  }
  return parts.join(' ').trim();
}

export function montantEnLettresDA(amount: number): string {
  const val = Number(amount || 0);
  const sign = val < 0 ? 'Moins ' : '';
  const totalCentimes = Math.round(Math.abs(val) * 100);
  const dinars = Math.floor(totalCentimes / 100);
  const centimes = totalCentimes % 100;
  const dinarWords = intToFrenchWords(dinars);
  const dinarUnit = dinars > 1 ? 'Dinars Algériens' : 'Dinar Algérien';
  let result = `${sign}${dinarWords} ${dinarUnit}`;
  if (centimes > 0) {
    const centWords = intToFrenchWords(centimes);
    result += ` et ${centWords} centime${centimes > 1 ? 's' : ''}`;
  }
  return result.charAt(0).toUpperCase() + result.slice(1);
}

interface TvaBucket {
  taux: number;
  baseHT: number;
  montantTVA: number;
}

function computeTvaBreakdown(bon: any): {
  buckets: TvaBucket[];
  totalBrutHT: number;
  remiseGlobaleHT: number;
  netHT: number;
  totalTVA: number;
  totalTTC: number;
} {
  const lignes = Array.isArray(bon?.lignes) ? bon.lignes : [];
  let sumLineHT = 0;
  let sumLineTVA = 0;
  let sumLineTTC = 0;
  const map = new Map<number, { baseHT: number; montantTVA: number }>();

  for (const l of lignes) {
    const qte = Number(l.quantite || 0);
    const pu = Number(l.prix_unitaire || 0);
    const rem = Number(l.remise || 0);
    const taux = Number(l.tva_taux || 0);
    const ht =
      l.total_ht !== undefined
        ? Number(l.total_ht)
        : Number(Math.max(0, qte * pu - rem).toFixed(2));
    const ttc =
      l.total_ttc !== undefined
        ? Number(l.total_ttc)
        : Number((l.total ?? ht * (1 + taux / 100)).toFixed(2));
    const tva =
      l.total_tva !== undefined
        ? Number(l.total_tva)
        : Number(Math.max(0, ttc - ht).toFixed(2));

    sumLineHT += ht;
    sumLineTVA += tva;
    sumLineTTC += ttc;

    const prev = map.get(taux) || { baseHT: 0, montantTVA: 0 };
    map.set(taux, {
      baseHT: prev.baseHT + ht,
      montantTVA: prev.montantTVA + tva,
    });
  }

  const remiseGlobaleHT = Number(bon?.remise_montant || 0);
  const netHT =
    bon?.total_ht !== undefined
      ? Number(bon.total_ht)
      : Number(Math.max(0, sumLineHT - remiseGlobaleHT).toFixed(2));
  const totalTVA =
    bon?.tva_total !== undefined
      ? Number(bon.tva_total)
      : Number(sumLineTVA.toFixed(2));
  const droitTimbre = Number(bon?.droit_timbre || 0);
  const totalTTC =
    Number(bon?.total_ttc ?? bon?.total ?? netHT + totalTVA) + droitTimbre;
  const ratio = sumLineHT > 0 && remiseGlobaleHT > 0 ? netHT / sumLineHT : 1;

  const buckets = Array.from(map.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([taux, vals]) => ({
      taux,
      baseHT: Number((vals.baseHT * ratio).toFixed(2)),
      montantTVA: Number((vals.montantTVA * ratio).toFixed(2)),
    }));

  return {
    buckets,
    totalBrutHT: Number(sumLineHT.toFixed(2)),
    remiseGlobaleHT: Number(remiseGlobaleHT.toFixed(2)),
    netHT: Number(netHT.toFixed(2)),
    totalTVA: Number(totalTVA.toFixed(2)),
    totalTTC: Number(totalTTC.toFixed(2)),
  };
}

function renderProfilHeaderHtml(profil: any): string {
  const logo = safeLogoSrc(profil?.logo_data);
  const rc = profil?.registre_commerce || profil?.nrc || '';
  return `
    <div>
      ${logo ? `<img src="${escHtml(logo)}" alt="Logo" style="max-height:52px;margin-bottom:6px;display:block;" />` : ''}
      <div style="font-size:18px;font-weight:800;color:#0f172a;letter-spacing:-0.01em;">
        ${escHtml(profil?.forme_juridique ? `${profil.forme_juridique} ` : '')}${escHtml(profil?.nom || 'GESTION STOCK PRO')}
      </div>
      <div style="font-size:11px;color:#475569;line-height:1.45;margin-top:3px;">
        ${profil?.activite ? `<div><strong>${escHtml(profil.activite)}</strong></div>` : ''}
        ${
          profil?.adresse || profil?.ville
            ? `<div>${escHtml(profil?.adresse || '')}${profil?.ville ? ` — ${escHtml(profil.ville)}` : ''}${profil?.code_postal ? ` (${escHtml(profil.code_postal)})` : ''}</div>`
            : ''
        }
        ${
          profil?.telephone || profil?.email
            ? `<div>${profil?.telephone ? `Tél : ${escHtml(profil.telephone)}` : ''}${profil?.email ? ` · Email : ${escHtml(profil.email)}` : ''}</div>`
            : ''
        }
        ${
          profil?.nif || profil?.nis || rc || profil?.art_imp
            ? `<div>${[
                profil?.nif ? `NIF : ${escHtml(profil.nif)}` : '',
                profil?.nis ? `NIS : ${escHtml(profil.nis)}` : '',
                rc ? `RC : ${escHtml(rc)}` : '',
                profil?.art_imp ? `AI : ${escHtml(profil.art_imp)}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}</div>`
            : ''
        }
        ${
          profil?.banque || profil?.rib
            ? `<div>${profil?.banque ? `Banque : ${escHtml(profil.banque)} ` : ''}${profil?.rib ? `RIB : ${escHtml(profil.rib)}` : ''}</div>`
            : ''
        }
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════════════════════════════════════
// MODAL IMPRESSION PRO A4 / A5 — BON DE VENTE / LIVRAISON / BON D'ACHAT
// ══════════════════════════════════════════════════════════════════════════════
export function BonPrintModal({
  bon,
  kind,
  profil,
  onClose,
}: {
  bon: any;
  kind: 'vente' | 'achat';
  profil?: any;
  onClose: () => void;
}) {
  const [paperSize, setPaperSize] = useState<'a4' | 'a5'>('a4');
  const [docStyle, setDocStyle] = useState<'standard' | 'livraison_sans_prix'>('standard');
  const [printTheme, setPrintTheme] = useState<PrintThemeKey>(() => {
    const saved = localStorage.getItem('gs_print_theme') as PrintThemeKey | null;
    return saved && PRINT_THEMES[saved] ? saved : 'bleu';
  });
  const [showTvaDetail, setShowTvaDetail] = useState(true);
  const [showSignatures, setShowSignatures] = useState(true);

  const changePrintTheme = (key: PrintThemeKey) => {
    setPrintTheme(key);
    localStorage.setItem('gs_print_theme', key);
  };

  useEffect(() => {
    document.body.classList.add('erp-print-active');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('erp-print-active', 'erp-print-a5');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    if (paperSize === 'a5') {
      document.body.classList.add('erp-print-a5');
    } else {
      document.body.classList.remove('erp-print-a5');
    }
  }, [paperSize]);

  const breakdown = useMemo(() => computeTvaBreakdown(bon), [bon]);

  if (!bon) return null;

  const th = PRINT_THEMES[printTheme];
  const isVente = kind === 'vente';
  const droitTimbre = isVente ? Number(bon.droit_timbre || 0) : 0;
  const hidePrices = isVente && docStyle === 'livraison_sans_prix';
  const lignes = Array.isArray(bon.lignes) ? bon.lignes : [];
  const totalArticles = lignes.length;
  const totalPieces = lignes.reduce((s: number, l: any) => s + Number(l.quantite || 0), 0);
  const totalCartons = lignes.reduce((s: number, l: any) => {
    const fc = Number(l.facteur_conversion || 1);
    return s + Number(l.quantite || 0) / (fc > 0 ? fc : 1);
  }, 0);

  const tiersNom = isVente ? bon.client_nom : bon.fournisseur_nom;
  const tiersCode = isVente ? bon.client_code : bon.fournisseur_code;
  const tiersAdresse = isVente ? bon.client_adresse : bon.fournisseur_adresse;
  const tiersVille = isVente ? bon.client_ville : bon.fournisseur_ville;
  const tiersTel = isVente ? bon.client_tel : bon.fournisseur_tel;
  const tiersEmail = isVente ? bon.client_email : bon.fournisseur_email;
  const tiersNif = isVente ? bon.client_nif : bon.fournisseur_nif;
  const tiersNis = isVente ? bon.client_nis : bon.fournisseur_nis;
  const tiersRc = isVente ? bon.client_rc : bon.fournisseur_rc;
  const tiersAi = isVente ? bon.client_ai : bon.fournisseur_ai;
  const tiersSolde = isVente ? bon.client_solde : bon.fournisseur_solde;

  const docTitle = isVente
    ? hidePrices
      ? 'BON DE LIVRAISON'
      : 'BON DE VENTE'
    : "BON D'ACHAT / RÉCEPTION";
  const logoSrc = safeLogoSrc(profil?.logo_data);
  const rc = profil?.registre_commerce || profil?.nrc || '';

  const montantVerse = Number(bon.montant_verse ?? 0);
  const restePayer = Number(
    bon.reste_payer ?? Math.max(0, breakdown.totalTTC - montantVerse)
  );
  const renduMonnaie = Number(bon.rendu_monnaie ?? 0);

  const buildStandaloneHtml = () => {
    const lineRows = lignes
      .map((l: any, idx: number) => {
        const fc = Number(l.facteur_conversion || 1);
        const qte = Number(l.quantite || 0);
        const colis = Number(l.colis ?? (fc > 1 ? qte / fc : 0));
        const ht = Number(
          l.total_ht ?? Math.max(0, qte * Number(l.prix_unitaire || 0) - Number(l.remise || 0))
        );
        const tvaTaux = Number(l.tva_taux || 0);
        const ttc = Number(l.total_ttc ?? l.total ?? ht * (1 + tvaTaux / 100));
        return `<tr>
          <td style="text-align:center">${idx + 1}</td>
          <td>${escHtml(l.code_produit || '—')}</td>
          <td><strong>${escHtml(l.designation)}</strong></td>
          <td style="text-align:right;font-variant-numeric:tabular-nums">
            <strong>${qte}</strong>${fc > 1 ? `<div style="font-size:10px;color:#64748b">${colis.toFixed(2).replace(/\.00$/, '')} ${escHtml(l.unite || 'col.')} (×${fc})</div>` : ''}
          </td>
          ${
            hidePrices
              ? ''
              : `
                <td style="text-align:right;font-variant-numeric:tabular-nums">${escHtml(fmtDA(l.prix_unitaire))}</td>
                ${isVente ? `<td style="text-align:right;font-variant-numeric:tabular-nums">${Number(l.remise || 0) > 0 ? escHtml(fmtDA(l.remise)) : '—'}</td>` : ''}
                <td style="text-align:right;font-variant-numeric:tabular-nums">${escHtml(fmtDA(ht))}</td>
                <td style="text-align:center">${tvaTaux}%</td>
                <td style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${escHtml(fmtDA(ttc))}</td>
              `
          }
        </tr>`;
      })
      .join('');

    const tvaRows = breakdown.buckets
      .map(
        (b) => `<tr>
          <td>TVA ${b.taux}%</td>
          <td style="text-align:right">${escHtml(fmtDA(b.baseHT))}</td>
          <td style="text-align:right">${escHtml(fmtDA(b.montantTVA))}</td>
        </tr>`
      )
      .join('');

    return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>${escHtml(docTitle)} ${escHtml(bon.numero)}</title>
<style>
  @page { size: ${paperSize === 'a5' ? 'A5 portrait' : 'A4 portrait'}; margin: 10mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: ${paperSize === 'a5' ? '12px' : '22px'}; font-size: ${paperSize === 'a5' ? '10.5px' : '12px'}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid ${th.thBorder}; padding: 6px 8px; }
  th { background: ${th.thBg}; color: ${th.thText}; border-bottom: 2px solid ${th.accent}; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
  tr:nth-child(even) td { background: ${th.zebra}; }
</style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${th.accent};padding-bottom:12px;margin-bottom:14px;gap:16px;">
    ${renderProfilHeaderHtml(profil)}
    <div style="text-align:right;min-width:220px;">
      <div style="display:inline-block;padding:6px 14px;background:${th.badgeBg};color:${th.badgeText};border:1.5px solid ${th.badgeBorder};border-radius:4px;font-weight:800;font-size:15px;letter-spacing:0.04em;">
        ${escHtml(docTitle)}
      </div>
      <div style="font-size:15px;font-weight:800;margin-top:8px;">N° ${escHtml(bon.numero)}</div>
      <div style="font-size:11.5px;color:#475569;margin-top:4px;line-height:1.5;">
        <div>Date : <strong>${escHtml(bon.date_bon)}</strong></div>
        ${bon.date_echeance ? `<div>Échéance : <strong>${escHtml(bon.date_echeance)}</strong></div>` : ''}
        <div>Statut : <strong>${escHtml(bon.statut)}</strong></div>
        ${bon.facture_numero ? `<div>Facture associée : <strong>${escHtml(bon.facture_numero)}</strong></div>` : ''}
      </div>
    </div>
  </div>

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
    <div style="border:1px solid ${th.cardBorder};background:${th.cardBg};border-radius:5px;padding:10px 12px;">
      <div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:700;margin-bottom:4px;">
        ${isVente ? 'Client Destinataire' : 'Fournisseur'}
      </div>
      <div style="font-size:14px;font-weight:700;color:#0f172a;">
        ${escHtml(tiersNom || '—')} ${tiersCode ? `<span style="font-weight:500;color:#64748b;font-size:12px;">(${escHtml(tiersCode)})</span>` : ''}
      </div>
      <div style="font-size:11.5px;color:#475569;margin-top:4px;line-height:1.45;">
        ${tiersAdresse || tiersVille ? `<div>${escHtml(tiersAdresse || '')}${tiersVille ? ` · ${escHtml(tiersVille)}` : ''}</div>` : ''}
        ${tiersTel || tiersEmail ? `<div>${tiersTel ? `Tél : ${escHtml(tiersTel)}` : ''}${tiersEmail ? ` · ${escHtml(tiersEmail)}` : ''}</div>` : ''}
        ${tiersNif || tiersNis || tiersRc || tiersAi ? `<div>${[
          tiersNif ? `NIF : ${escHtml(tiersNif)}` : '',
          tiersNis ? `NIS : ${escHtml(tiersNis)}` : '',
          tiersRc ? `RC : ${escHtml(tiersRc)}` : '',
          tiersAi ? `AI : ${escHtml(tiersAi)}` : '',
        ].filter(Boolean).join(' · ')}</div>` : ''}
      </div>
    </div>
    <div style="border:1px solid ${th.cardBorder};background:${th.cardBg};border-radius:5px;padding:10px 12px;">
      <div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:700;margin-bottom:4px;">
        Informations Opération
      </div>
      <div style="font-size:11.5px;color:#334155;line-height:1.55;">
        <div>Articles : <strong>${totalArticles}</strong> · Total : <strong>${totalPieces}</strong> u. (${totalCartons.toFixed(2).replace(/\.00$/, '')} col.)</div>
        ${bon.mode_reglement ? `<div>Mode de règlement : <strong>${escHtml(bon.mode_reglement)}</strong></div>` : ''}
        ${bon.caissier_nom ? `<div>Établi par : <strong>${escHtml(bon.caissier_nom)}</strong></div>` : ''}
        ${bon.observations ? `<div>Observations : ${escHtml(bon.observations)}</div>` : ''}
      </div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:32px;text-align:center">#</th>
        <th style="width:82px">Réf.</th>
        <th>Désignation</th>
        <th style="width:105px;text-align:right">Qté / Colis</th>
        ${
          hidePrices
            ? ''
            : `
              <th style="width:88px;text-align:right">P.U. HT</th>
              ${isVente ? '<th style="width:76px;text-align:right">Remise</th>' : ''}
              <th style="width:94px;text-align:right">Total HT</th>
              <th style="width:48px;text-align:center">TVA</th>
              <th style="width:102px;text-align:right">Total TTC</th>
            `
        }
      </tr>
    </thead>
    <tbody>${lineRows}</tbody>
  </table>

  ${
    hidePrices
      ? ''
      : `
        <div style="display:grid;grid-template-columns:1.1fr 0.9fr;gap:16px;margin-top:14px;align-items:start;">
          <div>
            ${
              showTvaDetail && breakdown.buckets.length > 0
                ? `<table style="margin-bottom:10px;font-size:11px;">
                    <thead><tr><th>Taux TVA</th><th style="text-align:right">Base HT</th><th style="text-align:right">Montant TVA</th></tr></thead>
                    <tbody>${tvaRows}</tbody>
                  </table>`
                : ''
            }
            <div style="border:1px solid ${th.cardBorder};background:${th.cardBg};border-radius:4px;padding:8px 10px;font-size:11px;line-height:1.45;">
              <div style="color:#475569;font-weight:700;text-transform:uppercase;font-size:9.5px;">Arrêté le présent bon à la somme de :</div>
              <div style="font-weight:700;color:#0f172a;margin-top:2px;">${escHtml(montantEnLettresDA(breakdown.totalTTC))}</div>
            </div>
          </div>
          <div style="border:1px solid ${th.cardBorder};border-radius:5px;overflow:hidden;">
            <div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
              <span>Total Brut HT</span><strong>${escHtml(fmtDA(breakdown.totalBrutHT))}</strong>
            </div>
            ${
              breakdown.remiseGlobaleHT > 0
                ? `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#b45309;">
                    <span>Remise globale HT</span><strong>-${escHtml(fmtDA(breakdown.remiseGlobaleHT))}</strong>
                  </div>
                  <div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
                    <span>Total Net HT</span><strong>${escHtml(fmtDA(breakdown.netHT))}</strong>
                  </div>`
                : ''
            }
            <div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
              <span>Total TVA</span><strong>${escHtml(fmtDA(breakdown.totalTVA))}</strong>
            </div>
            ${
              isVente && droitTimbre > 0
                ? `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
                    <span>Droit de timbre (espèces)</span><strong>${escHtml(fmtDA(droitTimbre))}</strong>
                  </div>`
                : ''
            }
            <div style="display:flex;justify-content:space-between;padding:8px 10px;background:${th.totalBg};color:${th.totalText};border-top:2px solid ${th.accent};font-weight:800;font-size:13.5px;">
              <span>NET À PAYER TTC</span><span>${escHtml(fmtDA(breakdown.totalTTC))}</span>
            </div>
            ${
              isVente
                ? `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-top:1px solid #e2e8f0;">
                    <span>Montant Versé (${escHtml(bon.mode_reglement || 'Espèces')})</span><strong>${escHtml(fmtDA(montantVerse))}</strong>
                  </div>
                  ${
                    renduMonnaie > 0
                      ? `<div style="display:flex;justify-content:space-between;padding:5px 10px;border-top:1px solid #e2e8f0;color:#047857;">
                          <span>Rendu monnaie</span><strong>${escHtml(fmtDA(renduMonnaie))}</strong>
                        </div>`
                      : ''
                  }
                  <div style="display:flex;justify-content:space-between;padding:6px 10px;border-top:1px solid #e2e8f0;font-weight:700;color:${restePayer > 0 ? '#c2410c' : '#15803d'};">
                    <span>${restePayer > 0 ? 'Reste à Payer' : 'Statut Règlement'}</span>
                    <span>${restePayer > 0 ? escHtml(fmtDA(restePayer)) : 'SOLDÉ'}</span>
                  </div>`
                : ''
            }
          </div>
        </div>
      `
  }

  ${
    showSignatures
      ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:26px;">
          <div style="border:1px dashed #94a3b8;border-radius:4px;padding:8px 10px;min-height:66px;font-size:10.5px;color:#334155;">
            <strong>Cachet &amp; Signature Émetteur</strong>
          </div>
          <div style="border:1px dashed #94a3b8;border-radius:4px;padding:8px 10px;min-height:66px;font-size:10.5px;color:#334155;">
            <strong>Visa Contrôle / Magasin</strong>
          </div>
          <div style="border:1px dashed #94a3b8;border-radius:4px;padding:8px 10px;min-height:66px;font-size:10.5px;color:#334155;">
            <strong>Réception ${isVente ? 'Client' : 'Fournisseur'}</strong>
          </div>
        </div>`
      : ''
  }

  <div style="margin-top:18px;padding-top:8px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;font-size:10px;color:#64748b;">
    <span>${escHtml(profil?.pied_page || 'Document généré par Gestion Stock Pro')}</span>
    <span>Édité le ${new Date().toLocaleDateString('fr-FR')}</span>
  </div>
</body>
</html>`;
  };

  const sheetVars = {
    '--erp-th-bg': th.thBg,
    '--erp-th-text': th.thText,
    '--erp-th-border': th.thBorder,
    '--erp-th-accent': th.accent,
    '--erp-zebra': th.zebra,
  } as React.CSSProperties;

  return createPortal(
    <div className="modal-backdrop erp-print-backdrop">
      <div className={`modal-panel erp-print-modal ${paperSize === 'a5' ? 'is-a5' : ''}`}>
        {/* Barre d'outils Impression (non imprimée) */}
        <div
          className="no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 12,
            paddingBottom: 10,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div>
            <strong style={{ fontSize: 15 }}>
              {translateStatic("🖨 Aperçu Impression Pro —")}{" "}{bon.numero}
            </strong>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              {translateStatic("Format sobre éco-encre (")}{paperSize.toUpperCase()}{translateStatic(") lisible en couleur comme en noir & blanc")}</div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 4, overflow: 'hidden' }}>
              <button
                type="button"
                className={`btn ${paperSize === 'a4' ? '' : 'btn-muted'}`}
                style={{ borderRadius: 0, padding: '5px 10px' }}
                onClick={() => setPaperSize('a4')}
              >
                {translateStatic("📄 A4")}</button>
              <button
                type="button"
                className={`btn ${paperSize === 'a5' ? '' : 'btn-muted'}`}
                style={{ borderRadius: 0, padding: '5px 10px' }}
                onClick={() => setPaperSize('a5')}
              >
                {translateStatic("📋 A5")}</button>
            </div>

            <select
              className="select"
              value={printTheme}
              onChange={(e) => changePrintTheme(e.target.value as PrintThemeKey)}
              title={translateStatic("Style couleur d'impression")}
              style={{ padding: '5px 8px', fontSize: 12 }}
            >
              {(Object.keys(PRINT_THEMES) as PrintThemeKey[]).map((k) => (
                <option key={k} value={k}>
                  🎨 {PRINT_THEMES[k].label}
                </option>
              ))}
            </select>

            {isVente && (
              <select
                className="select"
                value={docStyle}
                onChange={(e) => setDocStyle(e.target.value as any)}
                style={{ padding: '5px 8px', fontSize: 12 }}
              >
                <option value="standard">{translateStatic("Bon de Vente Chiffré")}</option>
                <option value="livraison_sans_prix">{translateStatic("Bon de Livraison (sans prix)")}</option>
              </select>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showTvaDetail}
                onChange={(e) => setShowTvaDetail(e.target.checked)}
              />
              {translateStatic("Ventilation TVA")}</label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showSignatures}
                onChange={(e) => setShowSignatures(e.target.checked)}
              />
              {translateStatic("Signatures")}</label>

            <button
              type="button"
              className="btn btn-muted"
              onClick={() =>
                downloadHtmlFile(buildStandaloneHtml(), `${bon.numero}_${paperSize.toUpperCase()}.html`)
              }
            >
              {translateStatic("📥 Télécharger HTML")}</button>

            <button type="button" className="btn btn-green" onClick={() => window.print()}>
              {translateStatic("🖨 Imprimer / PDF")}</button>

            <button type="button" className="btn btn-muted" onClick={onClose}>
              {translateStatic("Fermer")}</button>
          </div>
        </div>

        {/* Feuille A4 / A5 Blanche Pro */}
        <div
          className={`erp-print-sheet ${paperSize === 'a5' ? 'erp-sheet-a5' : 'erp-sheet-a4'}`}
          style={{ ...sheetVars, position: 'relative' }}
        >
          {bon.statut === 'Annulé' && (
            <div
              style={{
                position: 'absolute',
                top: '38%',
                left: '50%',
                transform: 'translate(-50%, -50%) rotate(-24deg)',
                fontSize: 54,
                fontWeight: 900,
                color: 'rgba(220, 38, 38, 0.16)',
                border: '4px solid rgba(220, 38, 38, 0.2)',
                padding: '6px 26px',
                borderRadius: 8,
                pointerEvents: 'none',
                letterSpacing: '0.12em',
                zIndex: 2,
              }}
            >
              {translateStatic("ANNULÉ")}</div>
          )}

          {/* En-tête Société + Cadre Document */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 18,
              borderBottom: `2px solid ${th.accent}`,
              paddingBottom: 12,
              marginBottom: 14,
            }}
          >
            <div style={{ flex: 1 }}>
              {logoSrc && (
                <img
                  src={logoSrc}
                  alt={translateStatic("Logo entreprise")}
                  style={{ maxHeight: 54, maxWidth: 160, objectFit: 'contain', marginBottom: 6, display: 'block' }}
                />
              )}
              <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>
                {profil?.forme_juridique ? `${profil.forme_juridique} ` : ''}
                {profil?.nom || 'GESTION STOCK PRO'}
              </div>
              <div style={{ fontSize: 11.5, color: '#475569', lineHeight: 1.45, marginTop: 3 }}>
                {profil?.activite && <div style={{ fontWeight: 600, color: '#334155' }}>{profil.activite}</div>}
                {(profil?.adresse || profil?.ville) && (
                  <div>
                    {profil?.adresse}
                    {profil?.ville ? ` — ${profil.ville}` : ''}
                    {profil?.code_postal ? ` (${profil.code_postal})` : ''}
                  </div>
                )}
                {(profil?.telephone || profil?.email) && (
                  <div>
                    {profil?.telephone ? `Tél : ${profil.telephone}` : ''}
                    {profil?.email ? ` · Email : ${profil.email}` : ''}
                  </div>
                )}
                {(profil?.nif || profil?.nis || rc || profil?.art_imp) && (
                  <div>
                    {[
                      profil?.nif ? `NIF : ${profil.nif}` : '',
                      profil?.nis ? `NIS : ${profil.nis}` : '',
                      rc ? `RC : ${rc}` : '',
                      profil?.art_imp ? `AI : ${profil.art_imp}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                {(profil?.banque || profil?.rib) && (
                  <div>
                    {profil?.banque ? `Banque : ${profil.banque} ` : ''}
                    {profil?.rib ? `RIB : ${profil.rib}` : ''}
                  </div>
                )}
              </div>
            </div>

            <div style={{ textAlign: 'right', minWidth: 220 }}>
              <div
                style={{
                  display: 'inline-block',
                  padding: '6px 14px',
                  background: th.badgeBg,
                  color: th.badgeText,
                  border: `1.5px solid ${th.badgeBorder}`,
                  borderRadius: 4,
                  fontWeight: 800,
                  fontSize: 15,
                  letterSpacing: '0.04em',
                }}
              >
                {docTitle}
              </div>
              <div style={{ fontSize: 15, fontWeight: 800, marginTop: 8, color: '#0f172a' }}>
                {translateStatic("N°")}{" "}{bon.numero}
              </div>
              <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4, lineHeight: 1.5 }}>
                <div>
                  {translateStatic("Date :")}{" "}<strong style={{ color: '#0f172a' }}>{bon.date_bon}</strong>
                </div>
                {bon.date_echeance && (
                  <div>
                    {translateStatic("Échéance :")}{" "}<strong style={{ color: '#0f172a' }}>{bon.date_echeance}</strong>
                  </div>
                )}
                <div>
                  {translateStatic("Statut :")}{' '}
                  <strong style={{ color: bon.statut === 'Annulé' ? '#dc2626' : '#0f172a' }}>
                    {bon.statut}
                  </strong>
                </div>
                {bon.facture_numero && (
                  <div>
                    {translateStatic("Facture :")}{" "}<strong style={{ color: '#0f172a' }}>{bon.facture_numero}</strong>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2 colonnes : Tiers & Informations logistiques */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 12,
              marginBottom: 14,
            }}
          >
            <div
              style={{
                border: `1px solid ${th.cardBorder}`,
                background: th.cardBg,
                borderRadius: 5,
                padding: '10px 12px',
              }}
            >
              <div
                style={{
                  fontSize: 10,
                  textTransform: 'uppercase',
                  color: '#475569',
                  fontWeight: 700,
                  marginBottom: 4,
                }}
              >
                {isVente ? 'Client Destinataire' : 'Fournisseur Émetteur'}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
                {tiersNom || '—'}{' '}
                {tiersCode && (
                  <span style={{ fontWeight: 500, fontSize: 12, color: '#64748b' }}>
                    ({tiersCode})
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4, lineHeight: 1.45 }}>
                {(tiersAdresse || tiersVille) && (
                  <div>
                    {tiersAdresse}
                    {tiersVille ? ` · ${tiersVille}` : ''}
                  </div>
                )}
                {(tiersTel || tiersEmail) && (
                  <div>
                    {tiersTel ? `Tél : ${tiersTel}` : ''}
                    {tiersEmail ? ` · ${tiersEmail}` : ''}
                  </div>
                )}
                {(tiersNif || tiersNis || tiersRc || tiersAi) && (
                  <div>
                    {[
                      tiersNif ? `NIF : ${tiersNif}` : '',
                      tiersNis ? `NIS : ${tiersNis}` : '',
                      tiersRc ? `RC : ${tiersRc}` : '',
                      tiersAi ? `AI : ${tiersAi}` : '',
                    ].filter(Boolean).join(' · ')}
                  </div>
                )}
                {tiersSolde !== undefined && tiersCode !== 'CLT-COMPTOIR' && (
                  <div style={{ marginTop: 2, color: '#334155' }}>
                    {translateStatic("Solde compte actuel :")}{" "}<strong>{fmtDA(tiersSolde)}</strong>
                  </div>
                )}
              </div>
            </div>

            <div
              style={{
                border: `1px solid ${th.cardBorder}`,
                background: th.cardBg,
                borderRadius: 5,
                padding: '10px 12px',
              }}
            >
              <div
                style={{
                  fontSize: 10,
                  textTransform: 'uppercase',
                  color: '#475569',
                  fontWeight: 700,
                  marginBottom: 4,
                }}
              >
                {translateStatic("Références & Règlement")}</div>
              <div style={{ fontSize: 11.5, color: '#334155', lineHeight: 1.55 }}>
                <div>
                  {translateStatic("Volume :")}{" "}<strong>{totalArticles}</strong> {" "}{translateStatic("art. ·")}{' '}
                  <strong>{totalPieces}</strong> {" "}{translateStatic("unité(s) ·")}{' '}
                  <strong>{totalCartons.toFixed(2).replace(/\.00$/, '')}</strong> {" "}{translateStatic("colis")}</div>
                {bon.mode_reglement && (
                  <div>
                    {translateStatic("Mode de règlement :")}{" "}<strong>{bon.mode_reglement}</strong>
                  </div>
                )}
                {bon.caissier_nom && (
                  <div>
                    {translateStatic("Établi par :")}{" "}<strong>{bon.caissier_nom}</strong>
                  </div>
                )}
                {bon.observations && (
                  <div>
                    {translateStatic("Observations :")}{" "}<em>{bon.observations}</em>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tableau Articles */}
          <table className="erp-print-table">
            <thead>
              <tr>
                <th style={{ width: 32, textAlign: 'center' }}>#</th>
                <th style={{ width: 78 }}>{translateStatic("Réf.")}</th>
                <th>{translateStatic("Désignation")}</th>
                <th style={{ width: 108, textAlign: 'right' }}>{translateStatic("Qté / Colis")}</th>
                {!hidePrices && (
                  <>
                    <th style={{ width: 88, textAlign: 'right' }}>{translateStatic("P.U. HT")}</th>
                    {isVente && <th style={{ width: 74, textAlign: 'right' }}>{translateStatic("Remise")}</th>}
                    <th style={{ width: 92, textAlign: 'right' }}>{translateStatic("Total HT")}</th>
                    <th style={{ width: 48, textAlign: 'center' }}>{translateStatic("TVA")}</th>
                    <th style={{ width: 100, textAlign: 'right' }}>{translateStatic("Total TTC")}</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {lignes.map((l: any, idx: number) => {
                const fc = Number(l.facteur_conversion || 1);
                const qte = Number(l.quantite || 0);
                const colis = Number(l.colis ?? (fc > 1 ? qte / fc : 0));
                const ht = Number(
                  l.total_ht ??
                    Math.max(0, qte * Number(l.prix_unitaire || 0) - Number(l.remise || 0))
                );
                const tvaTaux = Number(l.tva_taux || 0);
                const ttc = Number(l.total_ttc ?? l.total ?? ht * (1 + tvaTaux / 100));
                return (
                  <tr key={l.id || idx}>
                    <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: 10.5 }}>
                      {l.code_produit || '—'}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{l.designation}</div>
                      {l.barcode && (
                        <div style={{ fontSize: 9.5, color: '#64748b' }}>
                          {translateStatic("CB :")}{" "}{l.barcode}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      <strong>{qte}</strong>
                      {fc > 1 && (
                        <div style={{ fontSize: 10, color: '#64748b' }}>
                          {colis.toFixed(2).replace(/\.00$/, '')} {l.unite || 'col.'} (×{fc})
                        </div>
                      )}
                    </td>
                    {!hidePrices && (
                      <>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {fmtDA(l.prix_unitaire)}
                        </td>
                        {isVente && (
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {Number(l.remise || 0) > 0 ? fmtDA(l.remise) : '—'}
                          </td>
                        )}
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {fmtDA(ht)}
                        </td>
                        <td style={{ textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                          {tvaTaux}%
                        </td>
                        <td
                          style={{
                            textAlign: 'right',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {fmtDA(ttc)}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Bas de page Financier : Ventilation TVA + Montant en lettres + Totaux */}
          {!hidePrices && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1.15fr 0.85fr',
                gap: 16,
                marginTop: 14,
                alignItems: 'start',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {showTvaDetail && breakdown.buckets.length > 0 && (
                  <table className="erp-print-table" style={{ fontSize: 11 }}>
                    <thead>
                      <tr>
                        <th>{translateStatic("Taux TVA")}</th>
                        <th style={{ textAlign: 'right' }}>{translateStatic("Base HT")}</th>
                        <th style={{ textAlign: 'right' }}>{translateStatic("Montant TVA")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {breakdown.buckets.map((b) => (
                        <tr key={b.taux}>
                          <td>{translateStatic("TVA")}{" "}{b.taux}%</td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {fmtDA(b.baseHT)}
                          </td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {fmtDA(b.montantTVA)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <div
                  style={{
                    border: `1px solid ${th.cardBorder}`,
                    background: th.cardBg,
                    borderRadius: 4,
                    padding: '8px 10px',
                    fontSize: 11,
                    lineHeight: 1.45,
                  }}
                >
                  <div
                    style={{
                      color: '#475569',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      fontSize: 9.5,
                    }}
                  >
                    {translateStatic("Arrêté le présent bon à la somme de :")}</div>
                  <div style={{ fontWeight: 700, color: '#0f172a', marginTop: 2 }}>
                    {montantEnLettresDA(breakdown.totalTTC)}
                  </div>
                </div>
              </div>

              <div
                style={{
                  border: `1px solid ${th.cardBorder}`,
                  borderRadius: 5,
                  overflow: 'hidden',
                  fontSize: 12,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <div className="erp-sum-row">
                  <span>{translateStatic("Total Brut HT")}</span>
                  <strong>{fmtDA(breakdown.totalBrutHT)}</strong>
                </div>
                {breakdown.remiseGlobaleHT > 0 && (
                  <>
                    <div className="erp-sum-row" style={{ color: '#b45309' }}>
                      <span>{translateStatic("Remise globale HT")}</span>
                      <strong>-{fmtDA(breakdown.remiseGlobaleHT)}</strong>
                    </div>
                    <div className="erp-sum-row">
                      <span>{translateStatic("Total Net HT")}</span>
                      <strong>{fmtDA(breakdown.netHT)}</strong>
                    </div>
                  </>
                )}
                <div className="erp-sum-row">
                  <span>{translateStatic("Total TVA")}</span>
                  <strong>{fmtDA(breakdown.totalTVA)}</strong>
                </div>
                {isVente && droitTimbre > 0 && (
                  <div className="erp-sum-row">
                    <span>{translateStatic("Droit de timbre (espèces)")}</span>
                    <strong>{fmtDA(droitTimbre)}</strong>
                  </div>
                )}
                <div
                  className="erp-sum-row"
                  style={{
                    background: th.totalBg,
                    color: th.totalText,
                    borderTop: `2px solid ${th.accent}`,
                    fontWeight: 800,
                    fontSize: 13.5,
                    padding: '8px 10px',
                  }}
                >
                  <span>{translateStatic("NET À PAYER TTC")}</span>
                  <span>{fmtDA(breakdown.totalTTC)}</span>
                </div>
                {isVente && (
                  <>
                    <div className="erp-sum-row">
                      <span>{translateStatic("Versé (")}{bon.mode_reglement || 'Espèces'})</span>
                      <strong>{fmtDA(montantVerse)}</strong>
                    </div>
                    {renduMonnaie > 0 && (
                      <div className="erp-sum-row" style={{ color: '#047857' }}>
                        <span>{translateStatic("Rendu monnaie")}</span>
                        <strong>{fmtDA(renduMonnaie)}</strong>
                      </div>
                    )}
                    <div
                      className="erp-sum-row"
                      style={{
                        fontWeight: 700,
                        color: restePayer > 0.01 ? '#c2410c' : '#15803d',
                      }}
                    >
                      <span>{restePayer > 0.01 ? 'Reste à payer' : 'Statut paiement'}</span>
                      <span>{restePayer > 0.01 ? fmtDA(restePayer) : 'SOLDÉ'}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Cadres Signatures */}
          {showSignatures && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 14,
                marginTop: 24,
              }}
            >
              <div className="erp-sign-box">
                <strong>{translateStatic("Cachet & Signature Émetteur")}</strong>
              </div>
              <div className="erp-sign-box">
                <strong>{translateStatic("Visa Contrôle / Magasin")}</strong>
              </div>
              <div className="erp-sign-box">
                <strong>{translateStatic("Réception")}{" "}{isVente ? 'Client' : 'Fournisseur'}</strong>
              </div>
            </div>
          )}

          <div
            style={{
              marginTop: 18,
              paddingTop: 8,
              borderTop: '1px solid #cbd5e1',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 10,
              color: '#64748b',
            }}
          >
            <span>{profil?.pied_page || 'Document commercial généré par Gestion Stock Pro'}</span>
            <span>{translateStatic("Édité le")}{" "}{new Date().toLocaleDateString('fr-FR')}</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// MODAL IMPRESSION PRO A4 — RELEVÉ DE SITUATION CLIENT / FOURNISSEUR
// ══════════════════════════════════════════════════════════════════════════════
export function SituationPrintModal({
  ledger,
  sitType,
  du,
  au,
  profil,
  onClose,
}: {
  ledger: any;
  sitType: 'client' | 'fournisseur';
  du?: string;
  au?: string;
  profil?: any;
  onClose: () => void;
}) {
  const [filterMode, setFilterMode] = useState<'all' | 'versements'>('all');
  const [printTheme, setPrintTheme] = useState<PrintThemeKey>(() => {
    const saved = localStorage.getItem('gs_print_theme') as PrintThemeKey | null;
    return saved && PRINT_THEMES[saved] ? saved : 'bleu';
  });
  const [showSignatures, setShowSignatures] = useState(true);

  const changePrintTheme = (key: PrintThemeKey) => {
    setPrintTheme(key);
    localStorage.setItem('gs_print_theme', key);
  };

  useEffect(() => {
    document.body.classList.add('erp-print-active');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('erp-print-active', 'erp-print-a5');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  if (!ledger) return null;

  const th = PRINT_THEMES[printTheme];
  const activeProfil = profil || ledger.profil;
  const rows = filterMode === 'versements' ? ledger.versements || [] : ledger.lignes || [];
  const isClient = sitType === 'client';
  const titleText = isClient
    ? 'RELEVÉ DE SITUATION CLIENT'
    : 'RELEVÉ DE SITUATION FOURNISSEUR';
  const logoSrc = safeLogoSrc(activeProfil?.logo_data);
  const rc = activeProfil?.registre_commerce || activeProfil?.nrc || '';

  const buildStandaloneHtml = () => {
    const trRows = rows
      .map(
        (l: any) => `<tr>
          <td>${escHtml(l.date)}</td>
          <td style="font-weight:600">${escHtml(l.numero)}</td>
          <td>${escHtml(l.libelle)}</td>
          <td style="color:#475569">${escHtml(l.observation || '—')}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums">${l.debit > 0 ? escHtml(fmtDA(l.debit)) : '—'}</td>
          <td style="text-align:right;color:#15803d;font-variant-numeric:tabular-nums">${l.credit > 0 ? escHtml(fmtDA(l.credit)) : '—'}</td>
          <td style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${escHtml(fmtDA(l.solde))}</td>
        </tr>`
      )
      .join('');

    return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>${escHtml(titleText)} — ${escHtml(ledger.tiers_nom)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 22px; font-size: 11.5px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid ${th.thBorder}; padding: 6px 8px; }
  th { background: ${th.thBg}; color: ${th.thText}; border-bottom: 2px solid ${th.accent}; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
  tr:nth-child(even) td { background: ${th.zebra}; }
</style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${th.accent};padding-bottom:12px;margin-bottom:14px;gap:16px;">
    ${renderProfilHeaderHtml(activeProfil)}
    <div style="text-align:right;min-width:230px;">
      <div style="display:inline-block;padding:6px 14px;background:${th.badgeBg};color:${th.badgeText};border:1.5px solid ${th.badgeBorder};border-radius:4px;font-weight:800;font-size:14px;">
        ${escHtml(titleText)}
      </div>
      <div style="font-size:12px;color:#475569;margin-top:8px;line-height:1.5;">
        <div>Période : <strong>${escHtml(du || 'Origine')} → ${escHtml(au || "Aujourd'hui")}</strong></div>
        <div>Date d'édition : <strong>${new Date().toLocaleDateString('fr-FR')}</strong></div>
        <div>Opérations affichées : <strong>${rows.length}</strong></div>
      </div>
    </div>
  </div>

  <div style="display:grid;grid-template-columns:1fr 1.2fr;gap:12px;margin-bottom:14px;">
    <div style="border:1px solid ${th.cardBorder};background:${th.cardBg};border-radius:5px;padding:10px 12px;">
      <div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:700;margin-bottom:3px;">
        Compte ${isClient ? 'Client' : 'Fournisseur'}
      </div>
      <div style="font-size:14px;font-weight:700;">${escHtml(ledger.tiers_nom)} (${escHtml(ledger.tiers_code)})</div>
      <div style="font-size:11px;color:#475569;margin-top:4px;line-height:1.45;">
        ${ledger.tiers_adresse || ledger.tiers_ville ? `<div>${escHtml(ledger.tiers_adresse || '')}${ledger.tiers_ville ? ` · ${escHtml(ledger.tiers_ville)}` : ''}</div>` : ''}
        ${ledger.tiers_tel || ledger.tiers_email ? `<div>${ledger.tiers_tel ? `Tél : ${escHtml(ledger.tiers_tel)}` : ''}${ledger.tiers_email ? ` · ${escHtml(ledger.tiers_email)}` : ''}</div>` : ''}
        ${ledger.tiers_nif ? `<div>NIF : ${escHtml(ledger.tiers_nif)}</div>` : ''}
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;">
      <div style="border:1px solid ${th.cardBorder};background:#ffffff;border-radius:5px;padding:8px 10px;">
        <div style="font-size:10px;color:#475569;text-transform:uppercase;">Report Début Période</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px;">${escHtml(fmtDA(ledger.solde_report))}</div>
      </div>
      <div style="border:1px solid ${th.cardBorder};background:#ffffff;border-radius:5px;padding:8px 10px;">
        <div style="font-size:10px;color:#475569;text-transform:uppercase;">Total Débit (+)</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px;color:#1d4ed8;">${escHtml(fmtDA(ledger.total_debit))}</div>
      </div>
      <div style="border:1px solid ${th.cardBorder};background:#ffffff;border-radius:5px;padding:8px 10px;">
        <div style="font-size:10px;color:#475569;text-transform:uppercase;">Total Crédit (-)</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px;color:#15803d;">${escHtml(fmtDA(ledger.total_credit))}</div>
      </div>
      <div style="border:1.5px solid ${th.accent};background:${th.totalBg};color:${th.totalText};border-radius:5px;padding:8px 10px;">
        <div style="font-size:10px;color:${th.totalText};text-transform:uppercase;font-weight:700;">Solde Final Compte</div>
        <div style="font-size:14px;font-weight:800;margin-top:2px;">${escHtml(fmtDA(ledger.solde_final))}</div>
      </div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:78px">Date</th>
        <th style="width:115px">N° Pièce</th>
        <th>Nature / Libellé</th>
        <th>Observations</th>
        <th style="width:92px;text-align:right">Débit</th>
        <th style="width:92px;text-align:right">Crédit</th>
        <th style="width:102px;text-align:right">Solde Cumulé</th>
      </tr>
    </thead>
    <tbody>
      <tr style="background:${th.cardBg};">
        <td>${escHtml(du || '—')}</td>
        <td style="font-weight:700">REPORT</td>
        <td><strong>Report à nouveau début de période</strong></td>
        <td>—</td>
        <td style="text-align:right">—</td>
        <td style="text-align:right">—</td>
        <td style="text-align:right;font-weight:700">${escHtml(fmtDA(ledger.solde_report))}</td>
      </tr>
      ${trRows}
    </tbody>
    <tfoot>
      <tr style="background:${th.totalBg};color:${th.totalText};font-weight:800;">
        <td colspan="4" style="text-align:right;border-top:2px solid ${th.accent};">TOTAUX PÉRIODE / SOLDE FINAL :</td>
        <td style="text-align:right;border-top:2px solid ${th.accent};">${escHtml(fmtDA(ledger.total_debit))}</td>
        <td style="text-align:right;color:#15803d;border-top:2px solid ${th.accent};">${escHtml(fmtDA(ledger.total_credit))}</td>
        <td style="text-align:right;border-top:2px solid ${th.accent};">${escHtml(fmtDA(ledger.solde_final))}</td>
      </tr>
    </tfoot>
  </table>

  <div style="margin-top:12px;border:1px solid ${th.cardBorder};background:${th.cardBg};border-radius:4px;padding:8px 10px;font-size:11px;">
    <span style="color:#475569;font-weight:700;text-transform:uppercase;font-size:9.5px;">Arrêté le solde du présent relevé à la somme de : </span>
    <strong>${escHtml(montantEnLettresDA(ledger.solde_final))}</strong>
  </div>

  ${
    showSignatures
      ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:24px;">
          <div style="border:1px dashed #94a3b8;border-radius:4px;padding:8px 10px;min-height:66px;font-size:10.5px;color:#334155;">
            <strong>Visa Service Comptabilité / Direction</strong>
          </div>
          <div style="border:1px dashed #94a3b8;border-radius:4px;padding:8px 10px;min-height:66px;font-size:10.5px;color:#334155;">
            <strong>Bon pour accord / Cachet &amp; Signature ${isClient ? 'Client' : 'Fournisseur'}</strong>
          </div>
        </div>`
      : ''
  }
</body>
</html>`;
  };

  const sheetVars = {
    '--erp-th-bg': th.thBg,
    '--erp-th-text': th.thText,
    '--erp-th-border': th.thBorder,
    '--erp-th-accent': th.accent,
    '--erp-zebra': th.zebra,
  } as React.CSSProperties;

  return createPortal(
    <div className="modal-backdrop erp-print-backdrop">
      <div className="modal-panel erp-print-modal">
        {/* Barre d'outils (non imprimée) */}
        <div
          className="no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 12,
            paddingBottom: 10,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div>
            <strong style={{ fontSize: 15 }}>
              {translateStatic("🖨 Aperçu Impression Relevé —")}{" "}{ledger.tiers_nom}
            </strong>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              {translateStatic("Format grand livre comptable A4 éco-encre, lisible en couleur comme en noir & blanc")}</div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="select"
              value={printTheme}
              onChange={(e) => changePrintTheme(e.target.value as PrintThemeKey)}
              title={translateStatic("Style couleur d'impression")}
              style={{ padding: '5px 8px', fontSize: 12 }}
            >
              {(Object.keys(PRINT_THEMES) as PrintThemeKey[]).map((k) => (
                <option key={k} value={k}>
                  🎨 {PRINT_THEMES[k].label}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as any)}
              style={{ padding: '5px 8px', fontSize: 12 }}
            >
              <option value="all">{translateStatic("Toutes les opérations (")}{(ledger.lignes || []).length})</option>
              <option value="versements">
                {translateStatic("Versements uniquement (")}{(ledger.versements || []).length})
              </option>
            </select>

            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showSignatures}
                onChange={(e) => setShowSignatures(e.target.checked)}
              />
              {translateStatic("Cadres signatures")}</label>

            <button
              type="button"
              className="btn btn-muted"
              onClick={() =>
                downloadHtmlFile(
                  buildStandaloneHtml(),
                  `situation_${ledger.tiers_code || 'tiers'}_${new Date().toISOString().slice(0, 10)}.html`
                )
              }
            >
              {translateStatic("📥 Télécharger HTML")}</button>

            <button type="button" className="btn btn-green" onClick={() => window.print()}>
              {translateStatic("🖨 Imprimer / PDF")}</button>

            <button type="button" className="btn btn-muted" onClick={onClose}>
              {translateStatic("Fermer")}</button>
          </div>
        </div>

        {/* Feuille A4 Relevé */}
        <div className="erp-print-sheet erp-sheet-a4" style={sheetVars}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 18,
              borderBottom: `2px solid ${th.accent}`,
              paddingBottom: 12,
              marginBottom: 14,
            }}
          >
            <div style={{ flex: 1 }}>
              {logoSrc && (
                <img
                  src={logoSrc}
                  alt={translateStatic("Logo")}
                  style={{ maxHeight: 52, maxWidth: 160, objectFit: 'contain', marginBottom: 6, display: 'block' }}
                />
              )}
              <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>
                {activeProfil?.forme_juridique ? `${activeProfil.forme_juridique} ` : ''}
                {activeProfil?.nom || 'GESTION STOCK PRO'}
              </div>
              <div style={{ fontSize: 11, color: '#475569', lineHeight: 1.45, marginTop: 3 }}>
                {activeProfil?.activite && <div style={{ fontWeight: 600 }}>{activeProfil.activite}</div>}
                {(activeProfil?.adresse || activeProfil?.ville) && (
                  <div>
                    {activeProfil?.adresse}
                    {activeProfil?.ville ? ` — ${activeProfil.ville}` : ''}
                  </div>
                )}
                {(activeProfil?.telephone || activeProfil?.email) && (
                  <div>
                    {activeProfil?.telephone ? `Tél : ${activeProfil.telephone}` : ''}
                    {activeProfil?.email ? ` · Email : ${activeProfil.email}` : ''}
                  </div>
                )}
                {(activeProfil?.nif || activeProfil?.nis || rc) && (
                  <div>
                    {[
                      activeProfil?.nif ? `NIF : ${activeProfil.nif}` : '',
                      activeProfil?.nis ? `NIS : ${activeProfil.nis}` : '',
                      rc ? `RC : ${rc}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>

            <div style={{ textAlign: 'right', minWidth: 230 }}>
              <div
                style={{
                  display: 'inline-block',
                  padding: '6px 14px',
                  background: th.badgeBg,
                  color: th.badgeText,
                  border: `1.5px solid ${th.badgeBorder}`,
                  borderRadius: 4,
                  fontWeight: 800,
                  fontSize: 14,
                  letterSpacing: '0.03em',
                }}
              >
                {titleText}
              </div>
              <div style={{ fontSize: 11.5, color: '#475569', marginTop: 8, lineHeight: 1.55 }}>
                <div>
                  {translateStatic("Période :")}{" "}<strong style={{ color: '#0f172a' }}>{du || 'Origine'} → {au || "Aujourd'hui"}</strong>
                </div>
                <div>
                  {translateStatic("Édité le :")}{" "}<strong style={{ color: '#0f172a' }}>{new Date().toLocaleDateString('fr-FR')}</strong>
                </div>
                <div>
                  {translateStatic("Lignes :")}{" "}<strong style={{ color: '#0f172a' }}>{rows.length}</strong> {" "}{translateStatic("opération(s)")}</div>
              </div>
            </div>
          </div>

          {/* Tiers + Synthèse Chiffrée */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1.25fr',
              gap: 12,
              marginBottom: 14,
            }}
          >
            <div
              style={{
                border: `1px solid ${th.cardBorder}`,
                background: th.cardBg,
                borderRadius: 5,
                padding: '10px 12px',
              }}
            >
              <div
                style={{
                  fontSize: 10,
                  textTransform: 'uppercase',
                  color: '#475569',
                  fontWeight: 700,
                  marginBottom: 4,
                }}
              >
                {translateStatic("Compte")}{" "}{isClient ? 'Client' : 'Fournisseur'}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
                {ledger.tiers_nom}{' '}
                <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>
                  ({ledger.tiers_code})
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#475569', marginTop: 4, lineHeight: 1.45 }}>
                {(ledger.tiers_adresse || ledger.tiers_ville) && (
                  <div>
                    {ledger.tiers_adresse}
                    {ledger.tiers_ville ? ` · ${ledger.tiers_ville}` : ''}
                  </div>
                )}
                {(ledger.tiers_tel || ledger.tiers_email) && (
                  <div>
                    {ledger.tiers_tel ? `Tél : ${ledger.tiers_tel}` : ''}
                    {ledger.tiers_email ? ` · ${ledger.tiers_email}` : ''}
                  </div>
                )}
                {ledger.tiers_nif && <div>{translateStatic("NIF :")}{" "}{ledger.tiers_nif}</div>}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              <div style={{ border: `1px solid ${th.cardBorder}`, background: '#ffffff', borderRadius: 5, padding: '8px 10px' }}>
                <div style={{ fontSize: 10, color: '#475569', textTransform: 'uppercase', fontWeight: 600 }}>
                  {translateStatic("Report Début Période")}</div>
                <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                  {fmtDA(ledger.solde_report)}
                </div>
              </div>
              <div style={{ border: `1px solid ${th.cardBorder}`, background: '#ffffff', borderRadius: 5, padding: '8px 10px' }}>
                <div style={{ fontSize: 10, color: '#475569', textTransform: 'uppercase', fontWeight: 600 }}>
                  {translateStatic("Total Débit (+)")}</div>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    marginTop: 2,
                    color: '#1d4ed8',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {fmtDA(ledger.total_debit)}
                </div>
              </div>
              <div style={{ border: `1px solid ${th.cardBorder}`, background: '#ffffff', borderRadius: 5, padding: '8px 10px' }}>
                <div style={{ fontSize: 10, color: '#475569', textTransform: 'uppercase', fontWeight: 600 }}>
                  {translateStatic("Total Crédit (-)")}</div>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    marginTop: 2,
                    color: '#15803d',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {fmtDA(ledger.total_credit)}
                </div>
              </div>
              <div
                style={{
                  border: `1.5px solid ${th.accent}`,
                  background: th.totalBg,
                  color: th.totalText,
                  borderRadius: 5,
                  padding: '8px 10px',
                }}
              >
                <div style={{ fontSize: 10, color: th.totalText, textTransform: 'uppercase', fontWeight: 700 }}>
                  {translateStatic("Solde Net Final")}</div>
                <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                  {fmtDA(ledger.solde_final)}
                </div>
              </div>
            </div>
          </div>

          {/* Tableau Grand Livre */}
          <table className="erp-print-table">
            <thead>
              <tr>
                <th style={{ width: 78 }}>{translateStatic("Date")}</th>
                <th style={{ width: 115 }}>{translateStatic("N° Pièce")}</th>
                <th>{translateStatic("Nature / Libellé")}</th>
                <th>{translateStatic("Observations")}</th>
                <th style={{ width: 92, textAlign: 'right' }}>{translateStatic("Débit")}</th>
                <th style={{ width: 92, textAlign: 'right' }}>{translateStatic("Crédit")}</th>
                <th style={{ width: 104, textAlign: 'right' }}>{translateStatic("Solde Cumulé")}</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ background: th.cardBg }}>
                <td>{du || '—'}</td>
                <td style={{ fontWeight: 700 }}>{translateStatic("REPORT")}</td>
                <td>
                  <strong>{translateStatic("Report à nouveau début de période")}</strong>
                </td>
                <td style={{ color: '#64748b' }}>—</td>
                <td style={{ textAlign: 'right' }}>—</td>
                <td style={{ textAlign: 'right' }}>—</td>
                <td style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {fmtDA(ledger.solde_report)}
                </td>
              </tr>
              {rows.map((l: any, idx: number) => (
                <tr key={`${l.type}-${l.id}-${idx}`}>
                  <td>{l.date}</td>
                  <td style={{ fontWeight: 600 }}>{l.numero}</td>
                  <td>{l.libelle}</td>
                  <td style={{ color: '#475569' }}>{l.observation || '—'}</td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {l.debit > 0 ? fmtDA(l.debit) : '—'}
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      color: '#15803d',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {l.credit > 0 ? fmtDA(l.credit) : '—'}
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {fmtDA(l.solde)}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: 14 }}>
                    {translateStatic("Aucune opération enregistrée sur cette période.")}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr style={{ background: th.totalBg, color: th.totalText, fontWeight: 800 }}>
                <td colSpan={4} style={{ textAlign: 'right', borderTop: `2px solid ${th.accent}` }}>
                  {translateStatic("TOTAUX PÉRIODE / SOLDE FINAL :")}</td>
                <td style={{ textAlign: 'right', borderTop: `2px solid ${th.accent}`, fontVariantNumeric: 'tabular-nums' }}>
                  {fmtDA(ledger.total_debit)}
                </td>
                <td
                  style={{
                    textAlign: 'right',
                    color: '#15803d',
                    borderTop: `2px solid ${th.accent}`,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {fmtDA(ledger.total_credit)}
                </td>
                <td style={{ textAlign: 'right', borderTop: `2px solid ${th.accent}`, fontVariantNumeric: 'tabular-nums' }}>
                  {fmtDA(ledger.solde_final)}
                </td>
              </tr>
            </tfoot>
          </table>

          {/* Montant en lettres */}
          <div
            style={{
              marginTop: 12,
              border: `1px solid ${th.cardBorder}`,
              background: th.cardBg,
              borderRadius: 4,
              padding: '8px 10px',
              fontSize: 11,
            }}
          >
            <span
              style={{
                color: '#475569',
                fontWeight: 700,
                textTransform: 'uppercase',
                fontSize: 9.5,
              }}
            >
              {translateStatic("Arrêté le solde du présent relevé à la somme de :")}{' '}
            </span>
            <strong>{montantEnLettresDA(ledger.solde_final)}</strong>
          </div>

          {ledger.solde_global !== ledger.solde_final && (
            <div style={{ marginTop: 6, fontSize: 11, color: '#475569' }}>
              {translateStatic("Solde global actuel du compte (toutes périodes) :")}{' '}
              <strong style={{ color: '#0f172a' }}>{fmtDA(ledger.solde_global)}</strong>
            </div>
          )}

          {showSignatures && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 18,
                marginTop: 24,
              }}
            >
              <div className="erp-sign-box">
                <strong>{translateStatic("Visa Service Comptabilité / Direction")}</strong>
              </div>
              <div className="erp-sign-box">
                <strong>
                  {translateStatic("Bon pour accord / Cachet & Signature")}{" "}{isClient ? 'Client' : 'Fournisseur'}
                </strong>
              </div>
            </div>
          )}

          <div
            style={{
              marginTop: 18,
              paddingTop: 8,
              borderTop: '1px solid #cbd5e1',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 10,
              color: '#64748b',
            }}
          >
            <span>
              {activeProfil?.pied_page || 'Relevé comptable certifié — Gestion Stock Pro'}
            </span>
            <span>{translateStatic("Édité le")}{" "}{new Date().toLocaleDateString('fr-FR')}</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
