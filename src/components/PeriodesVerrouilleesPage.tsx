import { translateStatic } from '../i18n.tsx';
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Lock, LockOpen, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { apiFetch } from '../api.ts';
import {
  anneePrecedente,
  avertissementChevauchement,
  derniereCloture,
  formatDateFr,
  moisPrecedent,
  nbJours,
  trimestrePrecedent,
  validerPeriode,
} from '../shared/periodes.ts';

interface Periode {
  id: number;
  date_debut: string;
  date_fin: string;
  verrouille_par: string;
  verrouille_le: string;
  motif: string | null;
}

interface Integrite {
  ok: boolean;
  source: string;
  total: number;
  scelles: number;
  non_scelles: number;
  derniere_empreinte: string | null;
  rupture?: { id: number; raison: string };
}

interface Props {
  token: string;
  /** Sans rôle connu, la page reste en consultation seule. */
  userRole?: string;
}

const aujourdhui = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function PeriodesVerrouilleesPage({ token, userRole = '' }: Props) {
  const peutVerrouiller = userRole === 'admin' || userRole === 'comptable';
  const peutDeverrouiller = userRole === 'admin';

  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [debut, setDebut] = useState('');
  const [fin, setFin] = useState('');
  const [motif, setMotif] = useState('');
  const [saving, setSaving] = useState(false);
  const [integrite, setIntegrite] = useState<Integrite | null>(null);
  const [verification, setVerification] = useState(false);

  const charger = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await apiFetch<Periode[]>('/api/bureau/periodes-verrouillees', { token });
      setPeriodes(rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement des périodes');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void charger();
  }, [charger]);

  const raccourci = (r: { debut: string; fin: string }, libelle: string) => {
    setDebut(r.debut);
    setFin(r.fin);
    setMotif((m) => m || libelle);
    setMessage(null);
  };

  const erreurFormulaire = debut || fin ? validerPeriode(debut, fin) : null;
  const avertissement = !erreurFormulaire && debut && fin ? avertissementChevauchement(debut, fin, periodes) : null;

  const verrouiller = async () => {
    const invalide = validerPeriode(debut, fin);
    if (invalide) {
      setError(invalide);
      return;
    }
    const ok = window.confirm(
      `Verrouiller la période du ${formatDateFr(debut)} au ${formatDateFr(fin)} (${nbJours(debut, fin)} jours) ?\n\n` +
        'Toute création, modification, annulation ou suppression de pièce datée dans cette période sera refusée. ' +
        "Seul un administrateur pourra la déverrouiller."
    );
    if (!ok) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/api/bureau/periodes-verrouillees', {
        method: 'POST',
        token,
        body: JSON.stringify({ date_debut: debut, date_fin: fin, motif: motif.trim() || undefined }),
      });
      setMessage(`Période du ${formatDateFr(debut)} au ${formatDateFr(fin)} verrouillée.`);
      setDebut('');
      setFin('');
      setMotif('');
      await charger();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verrouillage impossible');
    } finally {
      setSaving(false);
    }
  };

  const deverrouiller = async (p: Periode) => {
    const ok = window.confirm(
      `Déverrouiller la période du ${formatDateFr(p.date_debut)} au ${formatDateFr(p.date_fin)} ?\n\n` +
        'Les pièces de cette période pourront de nouveau être modifiées. Cette action est inscrite au journal d\'audit.'
    );
    if (!ok) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/bureau/periodes-verrouillees/${p.id}`, { method: 'DELETE', token });
      setMessage(`Période du ${formatDateFr(p.date_debut)} au ${formatDateFr(p.date_fin)} déverrouillée.`);
      await charger();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Déverrouillage impossible');
    }
  };

  const verifierJournal = async () => {
    setVerification(true);
    setError(null);
    try {
      setIntegrite(await apiFetch<Integrite>('/api/bureau/audit-integrite', { token }));
    } catch (e) {
      setIntegrite(null);
      setError(e instanceof Error ? e.message : 'Vérification impossible');
    } finally {
      setVerification(false);
    }
  };

  const copier = async (texte: string) => {
    try {
      await navigator.clipboard.writeText(texte);
      setMessage('Empreinte copiée dans le presse-papiers.');
    } catch {
      setMessage('Copie impossible : sélectionnez l’empreinte et copiez-la manuellement.');
    }
  };

  const cloture = derniereCloture(periodes);
  const aujourd = aujourdhui();

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Lock size={20} strokeWidth={1.9} /> {" "}{translateStatic("Périodes comptables verrouillées")}</h2>
          <p className="page-subtitle">
            {translateStatic("Figez une période clôturée : plus aucune pièce datée dans cette période ne peut être modifiée.")}</p>
        </div>
        <button className="btn btn-muted" onClick={() => void charger()} disabled={loading}>
          <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
      </div>

      {error && <div className="alert-box alert-error" role="alert">{error}</div>}
      {message && <div className="alert-box alert-success" role="status">{message}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>
          {cloture
            ? `Dernière clôture : toutes les écritures jusqu’au ${formatDateFr(cloture)} sont figées.`
            : 'Aucune période verrouillée pour le moment.'}
        </div>
        <div style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.6 }}>
          <strong>{translateStatic("Refusé")}</strong> {" "}{translateStatic("dans une période verrouillée : créer, modifier, annuler ou supprimer une pièce (ventes, achats, factures, versements, retours, caisse, transferts) datée dans la période.")}<br />
          <strong>{translateStatic("Toujours possible")}</strong> {" "}{translateStatic(": encaisser aujourd’hui une facture ancienne, saisir des écritures datées d’aujourd’hui, modifier une observation.")}</div>
      </div>

      {peutVerrouiller ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>{translateStatic("Verrouiller une période")}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button className="btn btn-muted" type="button" onClick={() => raccourci(moisPrecedent(aujourd), 'Clôture mensuelle')}>
              {translateStatic("Mois dernier")}</button>
            <button className="btn btn-muted" type="button" onClick={() => raccourci(trimestrePrecedent(aujourd), 'Clôture trimestrielle')}>
              {translateStatic("Trimestre dernier")}</button>
            <button className="btn btn-muted" type="button" onClick={() => raccourci(anneePrecedente(aujourd), 'Clôture annuelle')}>
              {translateStatic("Année dernière")}</button>
          </div>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="per-debut">{translateStatic("Du")}</label>
              <input id="per-debut" className="input" type="date" value={debut} onChange={(e) => setDebut(e.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="per-fin">{translateStatic("Au (inclus)")}</label>
              <input id="per-fin" className="input" type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
            </div>
            <div className="form-field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="per-motif">{translateStatic("Motif (facultatif)")}</label>
              <input
                id="per-motif"
                className="input"
                maxLength={300}
                placeholder={translateStatic("Ex. : Clôture mensuelle — validée par le comptable")}
                value={motif}
                onChange={(e) => setMotif(e.target.value)}
              />
            </div>
          </div>
          {erreurFormulaire && <div style={{ color: 'var(--red)', marginTop: 8, fontSize: 13 }}>{erreurFormulaire}</div>}
          {avertissement && <div style={{ color: 'var(--orange)', marginTop: 8, fontSize: 13 }}>{avertissement}</div>}
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-primary" onClick={() => void verrouiller()} disabled={saving || !!erreurFormulaire || !debut || !fin}>
              <Lock size={15} strokeWidth={1.8} /> {saving ? 'Verrouillage…' : 'Verrouiller la période'}
            </button>
          </div>
        </div>
      ) : (
        <div className="alert-box" style={{ marginBottom: 16 }}>
          {translateStatic("Consultation seule : seuls l’administrateur et le comptable peuvent verrouiller une période.")}</div>
      )}

      <div className="table-wrap" style={{ marginBottom: 16 }}>
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Période")}</th>
              <th>{translateStatic("Durée")}</th>
              <th>{translateStatic("Motif")}</th>
              <th>{translateStatic("Verrouillée par")}</th>
              <th>{translateStatic("Le")}</th>
              {peutDeverrouiller && <th></th>}
            </tr>
          </thead>
          <tbody>
            {loading && periodes.length === 0 && (
              <tr>
                <td colSpan={peutDeverrouiller ? 6 : 5} style={{ textAlign: 'center', color: 'var(--muted)' }}>{translateStatic("Chargement…")}</td>
              </tr>
            )}
            {!loading && periodes.length === 0 && (
              <tr>
                <td colSpan={peutDeverrouiller ? 6 : 5} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  {translateStatic("Aucune période verrouillée.")}</td>
              </tr>
            )}
            {[...periodes]
              .sort((a, b) => b.date_debut.localeCompare(a.date_debut))
              .map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 600 }}>
                    <span className="badge badge-orange">
                      <Lock size={11} strokeWidth={2} /> {formatDateFr(p.date_debut)} → {formatDateFr(p.date_fin)}
                    </span>
                  </td>
                  <td>{nbJours(p.date_debut, p.date_fin)} {" "}{translateStatic("j")}</td>
                  <td>{p.motif || '—'}</td>
                  <td>{p.verrouille_par}</td>
                  <td>{formatDateFr(p.verrouille_le)}</td>
                  {peutDeverrouiller && (
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-muted" onClick={() => void deverrouiller(p)}>
                        <LockOpen size={14} strokeWidth={1.8} /> {" "}{translateStatic("Déverrouiller")}</button>
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {(userRole === 'admin' || userRole === 'comptable') && (
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={17} strokeWidth={1.9} /> {" "}{translateStatic("Intégrité du journal d’audit")}</div>
          <div style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 10, lineHeight: 1.6 }}>
            {translateStatic("Vérifie que personne n’a modifié ni supprimé d’entrée du journal.")}{" "}<strong>{translateStatic("À chaque clôture, notez l’empreinte ci-dessous hors de l’ordinateur")}</strong> {" "}{translateStatic("(papier, e-mail) : c’est elle qui permet de détecter la suppression des dernières entrées.")}</div>
          <button className="btn btn-muted" onClick={() => void verifierJournal()} disabled={verification}>
            <ShieldCheck size={15} strokeWidth={1.8} /> {verification ? 'Vérification…' : 'Vérifier le journal'}
          </button>
          {integrite && (
            <div style={{ marginTop: 12 }} role="status">
              {integrite.ok ? (
                <span className="badge badge-green">
                  <CheckCircle2 size={12} strokeWidth={2} /> {" "}{translateStatic("Chaîne intacte —")}{" "}{integrite.scelles} {" "}{translateStatic("entrée(s) scellée(s)")}{integrite.non_scelles > 0 ? `, ${integrite.non_scelles} en attente de scellement` : ''}
                </span>
              ) : (
                <span className="badge badge-red">
                  <XCircle size={12} strokeWidth={2} /> {" "}{translateStatic("Chaîne ROMPUE à l’entrée")}{" "}{integrite.rupture?.id} : {integrite.rupture?.raison}
                </span>
              )}
              {integrite.derniere_empreinte && (
                <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--muted)', fontSize: 12 }}>{translateStatic("Dernière empreinte :")}</span>
                  <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{integrite.derniere_empreinte}</code>
                  <button className="btn btn-muted" onClick={() => void copier(integrite.derniere_empreinte as string)}>
                    <Copy size={13} strokeWidth={1.8} /> {" "}{translateStatic("Copier")}</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
