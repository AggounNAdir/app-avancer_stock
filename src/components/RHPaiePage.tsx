import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Calendar, Download, FileSpreadsheet, Search, Eye, RefreshCw,
  ChevronLeft, ChevronRight, AlertTriangle, DollarSign
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

export function RHPaiePage({ token }: { token: string }) {
  const [paieData, setPaieData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [periode, setPeriode] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [format, setFormat] = useState<'json' | 'csv'>('json');
  const [previewMode, setPreviewMode] = useState(false);

  // Historique des périodes disponibles
  const [periodesDispo, setPeriodesDispo] = useState<string[]>([]);

  const loadPeriodes = async () => {
    try {
      // On récupère les employés actifs pour connaître les périodes
      const emps = await apiFetch('/api/bureau/rh/employes?limit=1000&statut=Actif', { token });
      // Générer les 12 derniers mois
      const periods = [];
      for (let i = 0; i < 24; i++) {
        const d = new Date();
        d.setMonth(d.getMonth() - i);
        periods.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
      setPeriodesDispo(periods);
    } catch (e) {
      console.error('Erreur chargement périodes', e);
    }
  };

  const loadPaie = async (exportFormat: 'json' | 'csv' = 'json') => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<any[]>(`/api/bureau/rh/export-paie/${periode}?format=${exportFormat}`, { token });
      if (exportFormat === 'csv') {
        // Téléchargement direct
        const blob = new Blob([data as unknown as string], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `paie_${periode}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        setMessage(`${translateStatic("Export CSV téléchargé :")} paie_${periode}.csv`);
      } else {
        setPaieData(data);
        setPreviewMode(true);
        setMessage(`${translateStatic("Aperçu paie")} ${periode} — ${data.length} ${translateStatic("employés")}`);
      }
    } catch (e: any) {
      if (e.status === 404) {
        setError(`${translateStatic("Aucune donnée de paie pour la période")} ${periode}`);
      } else {
        setError(e.message || `${translateStatic("Erreur chargement paie")}`);
      }
      setPaieData([]);
      setPreviewMode(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadPeriodes(); }, [token]);

  const handleExport = (fmt: 'json' | 'csv') => {
    setFormat(fmt);
    loadPaie(fmt);
  };

  const calcTotals = () => {
    return paieData.reduce((acc, emp) => ({
      total_gains: acc.total_gains + (emp.total_gains || 0),
      total_retenues: acc.total_retenues + (emp.total_retenues || 0),
      total_cotisations: acc.total_cotisations + (emp.total_cotisations || 0),
      net_a_payer: acc.net_a_payer + (emp.net_a_payer || 0)
    }), { total_gains: 0, total_retenues: 0, total_cotisations: 0, net_a_payer: 0 });
  };

  const totals = calcTotals();

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title"><DollarSign size={20} strokeWidth={1.9} /> {" "}{translateStatic("Paie & Export")}</h2>
          <p className="page-subtitle">{translateStatic("Génération de la paie mensuelle, export CSV pour logiciel comptable.")}</p>
        </div>
        <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
          <select className="select" style={{minWidth: 140}} value={periode} onChange={e => setPeriode(e.target.value)}>
            {periodesDispo.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <button className="btn btn-green" onClick={() => handleExport('csv')} disabled={loading}>
            <Download size={15} strokeWidth={1.8} /> {" "}{translateStatic("Exporter CSV")}
          </button>
          <button className="btn" onClick={() => handleExport('json')} disabled={loading}>
            <Eye size={15} strokeWidth={1.8} /> {" "}{translateStatic("Aperçu JSON")}
          </button>
          <button className="btn btn-muted" onClick={() => loadPaie('json')} disabled={loading}>
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}
          </button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      {previewMode && paieData.length > 0 && (
        <>
          {/* Résumé KPIs */}
          <div className="kpi-grid" style={{ marginBottom: 16 }}>
            <div className="card"><div className="kpi-label">{translateStatic("Total Gains")}</div><div className="kpi-value" style={{color: 'var(--green)'}}>{fmtDA(totals.total_gains)}</div></div>
            <div className="card"><div className="kpi-label">{translateStatic("Total Retenues")}</div><div className="kpi-value" style={{color: 'var(--red)'}}>{fmtDA(totals.total_retenues)}</div></div>
            <div className="card"><div className="kpi-label">{translateStatic("Total Cotisations")}</div><div className="kpi-value" style={{color: 'var(--orange)'}}>{fmtDA(totals.total_cotisations)}</div></div>
            <div className="card"><div className="kpi-label">{translateStatic("Net à Payer")}</div><div className="kpi-value" style={{color: 'var(--accent)', fontSize: 24}}>{fmtDA(totals.net_a_payer)}</div></div>
            <div className="card"><div className="kpi-label">{translateStatic("Nb Employés")}</div><div className="kpi-value">{paieData.length}</div></div>
            <div className="card"><div className="kpi-label">{translateStatic("Période")}</div><div className="kpi-value">{periode}</div></div>
          </div>

          {/* Alertes */}
          <div className="card" style={{marginBottom: 16, padding: 12, background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)'}}>
            <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
              <AlertTriangle size={18} strokeWidth={1.8} style={{color: 'var(--red)'}} />
              <strong>{translateStatic("Points de vigilance :")}</strong>
            </div>
            <ul style={{margin: '8px 0 0 20px', fontSize: 13, color: 'var(--red)'}}>
              {paieData.filter(e => !e.salaire_base || e.salaire_base === 0).map(e => (
                <li key={e.employe_id}>⚠ {e.nom} {e.prenom} ({e.matricule}) : {translateStatic("Salaire base à 0")}</li>
              ))}
              {paieData.filter(e => !e.rib).map(e => (
                <li key={e.employe_id + '_rib'}>⚠ {e.nom} {e.prenom} ({e.matricule}) : {translateStatic("RIB/IBAN manquant pour virement")}</li>
              ))}
              {paieData.length === 0 && <li>{translateStatic("Aucun employé actif avec salaire pour cette période")}</li>}
              {paieData.filter(e => e.salaire_base > 0 && e.rib).length === paieData.length && paieData.length > 0 && (
                <li style={{color: 'var(--green)'}}>✓ {translateStatic("Tous les employés ont un salaire et un RIB renseignés")}</li>
              )}
            </ul>
          </div>

          {/* Tableau détaillé */}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translateStatic("Matricule")}</th>
                  <th>{translateStatic("Employé")}</th>
                  <th>{translateStatic("Poste")}</th>
                  <th>{translateStatic("Département")}</th>
                  <th>{translateStatic("Salaire Base")}</th>
                  <th>{translateStatic("Prime Anc.")}</th>
                  <th>{translateStatic("Prime Resp.")}</th>
                  <th>{translateStatic("Prime Autre")}</th>
                  <th>{translateStatic("Total Gains")}</th>
                  <th>{translateStatic("Total Retenues")}</th>
                  <th>{translateStatic("Total Cotis.")}</th>
                  <th style={{fontWeight: 700}}>{translateStatic("Net à Payer")}</th>
                  <th>{translateStatic("Mode Paiement")}</th>
                  <th>{translateStatic("RIB")}</th>
                  <th>{translateStatic("Banque")}</th>
                </tr>
              </thead>
              <tbody>
                {paieData.map(emp => (
                  <tr key={emp.employe_id} style={{background: !emp.salaire_base || emp.salaire_base === 0 ? 'rgba(239, 68, 68, 0.05)' : undefined}}>
                    <td><strong>{emp.matricule}</strong></td>
                    <td>{emp.nom} {emp.prenom}</td>
                    <td>{emp.poste}</td>
                    <td>{emp.departement || '—'}</td>
                    <td style={{fontWeight: 600}}>{fmtDA(emp.salaire_base)}</td>
                    <td>{fmtDA(emp.prime_anciennete)}</td>
                    <td>{fmtDA(emp.prime_responsabilite)}</td>
                    <td>{fmtDA(emp.prime_autre)}</td>
                    <td style={{fontWeight: 600, color: 'var(--green)'}}>{fmtDA(emp.total_gains)}</td>
                    <td style={{color: 'var(--red)'}}>{fmtDA(emp.total_retenues)}</td>
                    <td style={{color: 'var(--orange)'}}>{fmtDA(emp.total_cotisations)}</td>
                    <td style={{fontWeight: 700, fontSize: 14, color: 'var(--accent)'}}>{fmtDA(emp.net_a_payer)}</td>
                    <td>{emp.mode_paiement}</td>
                    <td style={{fontFamily: 'monospace', fontSize: 11}}>{emp.rib || '<span style="color:var(--red)">' + translateStatic("MANQUANT") + '</span>'}</td>
                    <td>{emp.banque || '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{fontWeight: 700, background: 'var(--bg-secondary)'}}>
                  <td colSpan={4} style={{textAlign: 'right'}}>{translateStatic("TOTAUX")}</td>
                  <td>{fmtDA(paieData.reduce((s, e) => s + (e.salaire_base || 0), 0))}</td>
                  <td>{fmtDA(paieData.reduce((s, e) => s + (e.prime_anciennete || 0), 0))}</td>
                  <td>{fmtDA(paieData.reduce((s, e) => s + (e.prime_responsabilite || 0), 0))}</td>
                  <td>{fmtDA(paieData.reduce((s, e) => s + (e.prime_autre || 0), 0))}</td>
                  <td style={{color: 'var(--green)'}}>{fmtDA(totals.total_gains)}</td>
                  <td style={{color: 'var(--red)'}}>{fmtDA(totals.total_retenues)}</td>
                  <td style={{color: 'var(--orange)'}}>{fmtDA(totals.total_cotisations)}</td>
                  <td style={{color: 'var(--accent)', fontSize: 14}}>{fmtDA(totals.net_a_payer)}</td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

      {!previewMode && !loading && (
        <div className="card" style={{textAlign: 'center', padding: 60, color: 'var(--muted)'}}>
          <FileSpreadsheet size={48} strokeWidth={1.5} style={{marginBottom: 16, opacity: 0.5}} />
          <h3 style={{margin: '0 0 8px', color: 'var(--text)'}}>{translateStatic("Aucun aperçu chargé")}</h3>
          <p>{translateStatic("Sélectionnez une période et cliquez sur")} <strong>{translateStatic("Aperçu JSON")}</strong> {translateStatic("ou")} <strong>{translateStatic("Exporter CSV")}</strong>.</p>
        </div>
      )}

      {loading && !previewMode && (
        <div className="card" style={{textAlign: 'center', padding: 60}}>
          <div className="spinner" style={{margin: '0 auto 16px'}}></div>
          <p>{translateStatic("Génération de la paie en cours...")}</p>
        </div>
      )}
    </>
  );
}