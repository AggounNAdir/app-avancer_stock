import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calculator,
  FolderTree,
  Landmark,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';
import { calculerEtatsComptables } from '../shared/comptabilite.ts';

interface ComptabilitePageProps {
  token: string;
}

export function ComptabilitePage({ token }: ComptabilitePageProps) {
  const [activeTab, setActiveTab] = useState<'journaux' | 'balance' | 'resultat' | 'plan'>('journaux');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, [token]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/bureau/store', { token });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement comptabilité');
    } finally {
      setLoading(false);
    }
  };

  if (loading && !data) {
    return <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>{translateStatic("Chargement de la comptabilité...")}</div>;
  }

  if (error || !data) {
    return (
      <div className="alert-box alert-error">
        {error || 'Impossible de charger les données comptables.'}
      </div>
    );
  }

  const etats = calculerEtatsComptables(data);
  const bonsVenteActifs = (data.bons_vente || []).filter((b: any) => b.statut !== 'Annulé');
  const bonsAchatActifs = (data.bons_achat || []).filter((a: any) => a.statut !== 'Annulé');
  const retoursVenteActifs = (data.retours_vente || []).filter((r: any) => r.statut !== 'Annulé');
  const retoursAchatActifs = (data.retours_achat || []).filter((r: any) => r.statut !== 'Annulé');
  const avoirsFactures = (data.factures || []).filter((f: any) => f.type_facture === 'AVOIR');

  return (
    <div className="compta-container">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Calculator size={21} />
            <span>{translateStatic("Comptabilité & États Financiers (HT / TVA / COGS)")}</span>
          </h2>
          <p className="page-subtitle">
            {translateStatic("Journaux HT/TVA, coût des marchandises vendues (PMP), balance générale et compte de résultat normalisé.")}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-muted" onClick={() => window.print()}>
            <Printer size={14} />
            <span>{translateStatic("Imprimer")}</span>
          </button>
          <button type="button" className="btn btn-muted" onClick={loadData}>
            <RefreshCw size={14} />
            <span>{translateStatic("Actualiser")}</span>
          </button>
        </div>
      </div>

      {/* KPI Synthèse HT & Trésorerie */}
      <div className="compta-kpi-grid">
        <div className="card">
          <div className="kpi-label">{translateStatic("CA Net (HT)")}</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>{fmtDA(etats.caNetHT)}</div>
          <div className="compta-kpi-meta">
            {translateStatic("Brut :")}{" "}{fmtDA(etats.caBrutHT)} {" "}{translateStatic("− Retours :")}{" "}{fmtDA(etats.retoursVenteHT)}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">{translateStatic("Marge Brute (HT)")}</div>
          <div className="kpi-value" style={{ color: etats.margeBrute >= 0 ? 'var(--accent)' : 'var(--red)' }}>
            {fmtDA(etats.margeBrute)}
          </div>
          <div className="compta-kpi-meta">
            {translateStatic("Taux :")}{" "}{etats.tauxMargeBrute.toFixed(1)}{translateStatic("% · COGS :")}{" "}{fmtDA(etats.cogsHT)}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">{translateStatic("TVA Nette à Décaisser")}</div>
          <div className="kpi-value" style={{ color: etats.tvaADecaisser >= 0 ? 'var(--orange)' : 'var(--green)' }}>
            {fmtDA(etats.tvaADecaisser)}
          </div>
          <div className="compta-kpi-meta">
            {translateStatic("Collectée :")}{" "}{fmtDA(etats.tvaCollecteeNette)} {" "}{translateStatic("− Déductible :")}{" "}{fmtDA(etats.tvaDeductibleNette)}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">{translateStatic("Trésorerie Réelle")}</div>
          <div className="kpi-value">{fmtDA(etats.tresorerieTotale)}</div>
          <div className="compta-kpi-meta">
            {translateStatic("Caisses :")}{" "}{fmtDA(etats.tresorerieEspeces)} {" "}{translateStatic("· Banque :")}{" "}{fmtDA(etats.tresorerieBanque)}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">{translateStatic("Résultat Net (HT)")}</div>
          <div className="kpi-value" style={{ color: etats.resultatNet >= 0 ? 'var(--green)' : 'var(--red)' }}>
            {fmtDA(etats.resultatNet)}
          </div>
          <div className="compta-kpi-meta">
            {translateStatic("Stock final PMP :")}{" "}{fmtDA(etats.valeurStockFinal)}
          </div>
        </div>
      </div>

      <div className="tabs">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'journaux' ? 'active' : ''}`}
          onClick={() => setActiveTab('journaux')}
        >
          <BookOpen size={14} />
          <span>{translateStatic("Journaux (")}{bonsVenteActifs.length + bonsAchatActifs.length})</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'balance' ? 'active' : ''}`}
          onClick={() => setActiveTab('balance')}
        >
          <Scale size={14} />
          <span>{translateStatic("Balance Générale")}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'resultat' ? 'active' : ''}`}
          onClick={() => setActiveTab('resultat')}
        >
          <TrendingUp size={14} />
          <span>{translateStatic("Compte de Résultat")}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'plan' ? 'active' : ''}`}
          onClick={() => setActiveTab('plan')}
        >
          <FolderTree size={14} />
          <span>{translateStatic("Plan Comptable")}</span>
        </button>
      </div>

      {activeTab === 'journaux' && (
        <div className="compta-sections-stack">
          <div className="card">
            <h3 className="compta-card-title">
              {translateStatic("Journal des Ventes (")}{bonsVenteActifs.length} {" "}{translateStatic("pièces actives)")}</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("N° Pièce")}</th>
                    <th>{translateStatic("Client")}</th>
                    <th style={{ textAlign: 'right' }}>{translateStatic("Total HT")}</th>
                    <th style={{ textAlign: 'right' }}>{translateStatic("TVA Collectée")}</th>
                    <th style={{ textAlign: 'right' }}>{translateStatic("Total TTC")}</th>
                  </tr>
                </thead>
                <tbody>
                  {bonsVenteActifs.map((b: any) => {
                    const ttc = Number(b.total_ttc ?? b.total ?? 0);
                    const ht = b.total_ht != null ? Number(b.total_ht) : ttc;
                    const tva = b.tva_total != null ? Number(b.tva_total) : Number((ttc - ht).toFixed(2));
                    return (
                      <tr key={b.id}>
                        <td>{b.date_bon}</td>
                        <td><strong>{b.numero}</strong></td>
                        <td>{b.client_nom || `Client #${b.client_id}`}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(ht)}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(tva)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtDA(ttc)}</td>
                      </tr>
                    );
                  })}
                  {bonsVenteActifs.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                        {translateStatic("Aucune vente active.")}</td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="tfoot-summary">
                    <td colSpan={3}>{translateStatic("Total Brut Ventes")}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(etats.caBrutHT)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(etats.tvaCollecteeBrute)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(etats.ventesBrutTTC)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="card">
            <h3 className="compta-card-title">
              {translateStatic("Journal des Achats (")}{bonsAchatActifs.length} {" "}{translateStatic("pièces actives)")}</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("N° Pièce")}</th>
                    <th>{translateStatic("Fournisseur")}</th>
                    <th style={{ textAlign: 'right' }}>{translateStatic("Total HT")}</th>
                    <th style={{ textAlign: 'right' }}>{translateStatic("TVA Déductible")}</th>
                    <th style={{ textAlign: 'right' }}>{translateStatic("Total TTC")}</th>
                  </tr>
                </thead>
                <tbody>
                  {bonsAchatActifs.map((a: any) => {
                    const ttc = Number(a.total_ttc ?? a.total ?? 0);
                    const ht = a.total_ht != null ? Number(a.total_ht) : ttc;
                    const tva = a.tva_total != null ? Number(a.tva_total) : Number((ttc - ht).toFixed(2));
                    return (
                      <tr key={a.id}>
                        <td>{a.date_bon}</td>
                        <td><strong>{a.numero}</strong></td>
                        <td>{a.fournisseur_nom || `Fournisseur #${a.fournisseur_id}`}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(ht)}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(tva)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtDA(ttc)}</td>
                      </tr>
                    );
                  })}
                  {bonsAchatActifs.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                        {translateStatic("Aucun achat actif.")}</td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="tfoot-summary">
                    <td colSpan={3}>{translateStatic("Total Brut Achats")}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(etats.achatsBrutHT)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(etats.tvaDeductibleBrute)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(etats.achatsBrutTTC)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {(retoursVenteActifs.length > 0 || retoursAchatActifs.length > 0 || avoirsFactures.length > 0) && (
            <div className="card">
              <h3 className="compta-card-title">
                {translateStatic("Journal des Retours & Factures d'Avoir")}</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{translateStatic("Date")}</th>
                      <th>{translateStatic("N° Pièce")}</th>
                      <th>{translateStatic("Type")}</th>
                      <th>{translateStatic("Tiers / Origine")}</th>
                      <th style={{ textAlign: 'right' }}>{translateStatic("HT")}</th>
                      <th style={{ textAlign: 'right' }}>{translateStatic("TVA")}</th>
                      <th style={{ textAlign: 'right' }}>{translateStatic("TTC")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {retoursVenteActifs.map((r: any) => (
                      <tr key={`rv-${r.id}`}>
                        <td>{r.date_retour}</td>
                        <td><strong>{r.numero}</strong></td>
                        <td><span className="badge badge-orange">{translateStatic("Retour Client")}</span></td>
                        <td>{r.tiers_nom || `Client #${r.client_id}`}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(r.total_ht ?? r.total)}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(r.tva_total ?? 0)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--red)' }}>-{fmtDA(r.total)}</td>
                      </tr>
                    ))}
                    {retoursAchatActifs.map((r: any) => (
                      <tr key={`ra-${r.id}`}>
                        <td>{r.date_retour}</td>
                        <td><strong>{r.numero}</strong></td>
                        <td><span className="badge badge-blue">{translateStatic("Retour Fournisseur")}</span></td>
                        <td>{r.tiers_nom || `Fournisseur #${r.fournisseur_id}`}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(r.total_ht ?? r.total)}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(r.tva_total ?? 0)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtDA(r.total)}</td>
                      </tr>
                    ))}
                    {avoirsFactures.map((av: any) => (
                      <tr key={`av-${av.id}`}>
                        <td>{av.date_facture}</td>
                        <td><strong>{av.numero}</strong></td>
                        <td><span className="badge badge-red">{translateStatic("Avoir Facture")}</span></td>
                        <td>{av.client_nom} {" "}{translateStatic("(Origine :")}{" "}{av.facture_origine_numero || '—'})</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(av.total_ht)}</td>
                        <td style={{ textAlign: 'right' }}>{fmtDA(Number(av.total_ttc || 0) - Number(av.total_ht || 0))}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--red)' }}>{fmtDA(av.total_ttc)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'balance' && (
        <div className="card">
          <h3 className="compta-card-title">
            <Scale size={16} />
            <span>{translateStatic("Balance Générale des Comptes (Classes 3 à 7)")}</span>
          </h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translateStatic("Compte")}</th>
                  <th>{translateStatic("Intitulé du Compte")}</th>
                  <th style={{ textAlign: 'right' }}>{translateStatic("Débit (DA)")}</th>
                  <th style={{ textAlign: 'right' }}>{translateStatic("Crédit (DA)")}</th>
                  <th style={{ textAlign: 'right' }}>{translateStatic("Solde (DA)")}</th>
                  <th>{translateStatic("Sens")}</th>
                </tr>
              </thead>
              <tbody>
                {etats.balance.map((ligne) => (
                  <tr key={ligne.compte}>
                    <td><strong>{ligne.compte}</strong></td>
                    <td>{ligne.intitule}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(ligne.debit)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtDA(ligne.credit)}</td>
                    <td
                      style={{
                        textAlign: 'right',
                        fontWeight: 700,
                        color:
                          ligne.sensSolde === 'Créditeur'
                            ? 'var(--accent)'
                            : 'var(--text)',
                      }}
                    >
                      {fmtDA(ligne.solde)}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          ligne.sensSolde === 'Débiteur'
                            ? 'badge-blue'
                            : ligne.sensSolde === 'Créditeur'
                            ? 'badge-green'
                            : 'badge-muted'
                        }`}
                      >
                        {ligne.sensSolde}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="tfoot-summary">
                  <td colSpan={2}>{translateStatic("Totaux Balance")}</td>
                  <td style={{ textAlign: 'right' }}>{fmtDA(etats.totalBalanceDebit)}</td>
                  <td style={{ textAlign: 'right' }}>{fmtDA(etats.totalBalanceCredit)}</td>
                  <td colSpan={2} style={{ textAlign: 'right', color: 'var(--muted)' }}>
                    {translateStatic("TVA nette :")}{" "}{fmtDA(etats.tvaADecaisser)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'resultat' && (
        <div className="compta-resultat-grid">
          <div className="card">
            <h3 className="compta-card-title">
              <TrendingUp size={17} />
              <span>{translateStatic("Compte de Résultat (Hors Taxes & Variation de Stock)")}</span>
            </h3>
            <div className="compta-rows">
              <div className="compta-row">
                <span>{translateStatic("(+) Chiffre d'affaires brut (Ventes HT)")}</span>
                <strong>{fmtDA(etats.caBrutHT)}</strong>
              </div>
              <div className="compta-row">
                <span>{translateStatic("(-) Retours clients (HT)")}</span>
                <strong style={{ color: 'var(--red)' }}>-{fmtDA(etats.retoursVenteHT)}</strong>
              </div>
              <div className="compta-subtotal">
                <span><strong>{translateStatic("(=) Chiffre d'affaires Net HT (Compte 700)")}</strong></span>
                <strong style={{ color: 'var(--green)' }}>{fmtDA(etats.caNetHT)}</strong>
              </div>

              <div className="compta-row" style={{ marginTop: 6 }}>
                <span>{translateStatic("Achats nets de marchandises HT (607)")}</span>
                <span>{fmtDA(etats.achatsNetHT)}</span>
              </div>
              <div className="compta-row">
                <span>{translateStatic("Variation de stock (603 = Achats Nets − COGS)")}</span>
                <span style={{ color: etats.variationStock >= 0 ? 'var(--green)' : 'var(--orange)' }}>
                  {etats.variationStock >= 0 ? '+' : ''}{fmtDA(etats.variationStock)}
                </span>
              </div>
              <div className="compta-row">
                <span>{translateStatic("(-) Coût des marchandises vendues (COGS au PMP)")}</span>
                <strong style={{ color: 'var(--red)' }}>-{fmtDA(etats.cogsHT)}</strong>
              </div>
              <div className="compta-subtotal">
                <span><strong>{translateStatic("(=) Marge Brute Commerciale (")}{etats.tauxMargeBrute.toFixed(1)}%)</strong></span>
                <strong style={{ color: etats.margeBrute >= 0 ? 'var(--accent)' : 'var(--red)' }}>
                  {fmtDA(etats.margeBrute)}
                </strong>
              </div>

              <div className="compta-row" style={{ marginTop: 6 }}>
                <span>{translateStatic("(-) Charges & Dépenses d'Exploitation (Compte 650)")}</span>
                <strong style={{ color: 'var(--red)' }}>-{fmtDA(etats.chargesExploitation)}</strong>
              </div>

              <div className="compta-net-box">
                <span><strong>{translateStatic("= Résultat Net d'Exploitation (HT)")}</strong></span>
                <strong style={{ color: etats.resultatNet >= 0 ? 'var(--green)' : 'var(--red)' }}>
                  {fmtDA(etats.resultatNet)}
                </strong>
              </div>
            </div>
          </div>

          <div className="compta-sections-stack">
            <div className="card">
              <h4 className="compta-card-title">
                <Receipt size={16} />
                <span>{translateStatic("Situation TVA (Hors Résultat)")}</span>
              </h4>
              <div className="compta-rows" style={{ fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("TVA Collectée Brute")}</span>
                  <strong>{fmtDA(etats.tvaCollecteeBrute)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--muted)' }}>
                  <span>{translateStatic("(-) TVA sur Retours Clients")}</span>
                  <span>-{fmtDA(etats.tvaRetoursVente)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                  <span>{translateStatic("TVA Collectée Nette (4457)")}</span>
                  <strong>{fmtDA(etats.tvaCollecteeNette)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("TVA Déductible Nette (4456)")}</span>
                  <strong>-{fmtDA(etats.tvaDeductibleNette)}</strong>
                </div>
                <div className="compta-subtotal" style={{ fontWeight: 700, marginTop: 4 }}>
                  <span>{etats.tvaADecaisser >= 0 ? 'TVA à décaisser' : 'Crédit de TVA'}</span>
                  <span style={{ color: etats.tvaADecaisser >= 0 ? 'var(--orange)' : 'var(--green)' }}>
                    {fmtDA(Math.abs(etats.tvaADecaisser))}
                  </span>
                </div>
              </div>
            </div>

            <div className="card">
              <h4 className="compta-card-title">
                <Landmark size={16} />
                <span>{translateStatic("Flux & Position Bilantielle")}</span>
              </h4>
              <div className="compta-rows" style={{ fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("Stock Final Valorisé (PMP)")}</span>
                  <strong>{fmtDA(etats.valeurStockFinal)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("Créances Clients (411)")}</span>
                  <strong>{fmtDA(etats.creancesClients)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("Dettes Fournisseurs (401)")}</span>
                  <strong style={{ color: 'var(--red)' }}>{fmtDA(etats.dettesFournisseurs)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("Encaissements Clients reçus")}</span>
                  <span>{fmtDA(etats.totalEncaissementsClients)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{translateStatic("Règlements Fournisseurs versés")}</span>
                  <span>{fmtDA(etats.totalReglementsFournisseurs)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'plan' && (
        <div className="card">
          <h3 className="compta-card-title">
            <FolderTree size={16} />
            <span>{translateStatic("Plan Comptable Général (SCF / PCG)")}</span>
          </h3>
          <ul className="compta-plan-list">
            <li className="compta-plan-item">
              <strong>{translateStatic("Classe 3 - Stocks :")}</strong> {" "}{translateStatic("300 (Stocks de Marchandises valorisés au PMP)")}</li>
            <li className="compta-plan-item">
              <strong>{translateStatic("Classe 4 - Tiers & État :")}</strong> {" "}{translateStatic("401 (Fournisseurs), 411 (Clients), 4456 (TVA Déductible), 4457 (TVA Collectée)")}</li>
            <li className="compta-plan-item">
              <strong>{translateStatic("Classe 5 - Trésorerie :")}</strong> {" "}{translateStatic("512 (Banques / CCP), 530 (Caisses Espèces & Comptoir)")}</li>
            <li className="compta-plan-item">
              <strong>{translateStatic("Classe 6 - Charges :")}</strong> {" "}{translateStatic("603 (Variation des Stocks), 607 (Achats Nets HT), 650 (Charges & Dépenses d'Exploitation)")}</li>
            <li className="compta-plan-item">
              <strong>{translateStatic("Classe 7 - Produits :")}</strong> {" "}{translateStatic("700 (Ventes de Marchandises Nettes HT après déduction des retours)")}</li>
          </ul>
        </div>
      )}
    </div>
  );
}
