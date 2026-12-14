import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Globe,
  Inbox,
  LogOut,
  Menu,
  Package,
  Receipt,
  X,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

interface ClientProfile {
  id: number;
  code: string;
  nom: string;
  adresse?: string;
  tel?: string;
  email?: string;
  solde: number;
  plafond_credit?: number;
  bloquer_si_depasse?: number;
  niveau_prix?: string;
}

interface ProduitCat {
  id: number;
  code: string;
  designation: string;
  unite: string;
  facteur_conversion: number;
  prix_unitaire: number;
  stock_actuel: number;
  tva: number;
}

interface CommandeOut {
  id: number;
  numero: string;
  date_commande: string;
  statut: string;
  montant_total: number;
  observations?: string;
  reservation_expire_a?: string | null;
  lignes: {
    produit_id: number;
    designation: string;
    quantite: number;
    prix_unitaire: number;
    total: number;
  }[];
}

function nouvelleCleIdempotence(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return [
    Date.now().toString(36),
    Math.random().toString(36).slice(2),
    Math.random().toString(36).slice(2),
  ].join('-');
}

export function PortalClientView({
  token,
  onLogout,
}: {
  token: string;
  onLogout: () => void;
}) {
  const [section, setSection] = useState<
    'catalogue' | 'commandes' | 'factures' | 'situation'
  >('catalogue');
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [produits, setProduits] = useState<ProduitCat[]>([]);
  const [commandes, setCommandes] = useState<CommandeOut[]>([]);
  const [factures, setFactures] = useState<any[]>([]);
  const [situation, setSituation] = useState<any>(null);
  const [panier, setPanier] = useState<Record<number, number>>({});
  const [obs, setObs] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const submittingOrderRef = useRef(false);
  const pendingOrderKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const loadAll = async () => {
    try {
      const [me, prods, cmds, facs, sit] = await Promise.all([
        apiFetch<ClientProfile>('/api/portal/clients/me', { token }),
        apiFetch<ProduitCat[]>('/api/portal/produits?limit=100', { token }),
        apiFetch<CommandeOut[]>('/api/portal/commandes', { token }),
        apiFetch<any[]>('/api/portal/factures', { token }),
        apiFetch<any>('/api/portal/clients/me/situation', { token }),
      ]);
      setProfile(me);
      setProduits(prods);
      setCommandes(cmds);
      setFactures(facs);
      setSituation(sit);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur chargement portail');
    }
  };

  useEffect(() => {
    loadAll();
  }, [token]);

  const setQty = (pid: number, q: number) => {
    setPanier((prev) => {
      const next = { ...prev };
      if (q <= 0) delete next[pid];
      else next[pid] = q;
      return next;
    });
  };

  const totalPanier = Object.entries(panier).reduce((acc, [pidStr, q]) => {
    const p = produits.find((x) => x.id === Number(pidStr));
    if (!p) return acc;
    return acc + q * (p.facteur_conversion || 1) * p.prix_unitaire;
  }, 0);

  const passerCommande = async () => {
    if (submittingOrderRef.current) return;
    setErr(null);
    setMsg(null);
    const lignes = Object.entries(panier).map(([pidStr, quantite]) => ({
      produit_id: Number(pidStr),
      quantite,
    }));
    if (lignes.length === 0) return;
    submittingOrderRef.current = true;
    setSubmittingOrder(true);
    try {
      const fingerprint = JSON.stringify({ lignes, observations: obs });
      const pending = pendingOrderKeyRef.current;
      const idempotencyKey =
        pending?.fingerprint === fingerprint ? pending.key : nouvelleCleIdempotence();
      pendingOrderKeyRef.current = { fingerprint, key: idempotencyKey };
      const created = await apiFetch<CommandeOut & { credit_warning?: string | null }>(
        '/api/portal/commandes',
        {
          method: 'POST',
          token,
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify({ lignes, observations: obs }),
        }
      );
      pendingOrderKeyRef.current = null;
      setPanier({});
      setObs('');
      setMsg(
        `Commande ${created.numero} envoyée (${fmtDA(created.montant_total)}).${
          created.credit_warning ? ` ⚠️ ${created.credit_warning}` : ''
        }`
      );
      await loadAll();
      setSection('commandes');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur commande');
    } finally {
      submittingOrderRef.current = false;
      setSubmittingOrder(false);
    }
  };

  const sectionTitle =
    section === 'catalogue'
      ? 'Catalogue'
      : section === 'commandes'
      ? 'Mes Commandes'
      : section === 'factures'
      ? 'Mes Factures'
      : 'Situation';

  const selectSection = (next: 'catalogue' | 'commandes' | 'factures' | 'situation') => {
    setSection(next);
    setMobileMenuOpen(false);
  };

  return (
    <div className="app-shell">
      <header className="mobile-topbar no-print">
        <div className="mobile-topbar-left">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={translateStatic("Ouvrir le menu portail")}
          >
            <Menu size={20} />
          </button>
          <span className="mobile-topbar-title">{translateStatic("Portail Client ·")}{" "}{sectionTitle}</span>
        </div>
        {profile && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--orange)', whiteSpace: 'nowrap' }}>
            {fmtDA(profile.solde)}
          </span>
        )}
      </header>

      {mobileMenuOpen && (
        <div
          className="sidebar-backdrop no-print"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark">
            <Globe size={18} strokeWidth={2.2} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>{translateStatic("PORTAIL CLIENT")}</span>
          </span>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label={translateStatic("Fermer le menu")}
          >
            <X size={18} />
          </button>
        </div>
        <div className="sidebar-nav">
          <button
            type="button"
            className={`nav-item-btn ${section === 'catalogue' ? 'active' : ''}`}
            onClick={() => selectSection('catalogue')}
          >
            <span className="nav-item-label">
              <Package size={15} />
              <span>{translateStatic("Catalogue & Commande")}</span>
            </span>
          </button>
          <button
            type="button"
            className={`nav-item-btn ${section === 'commandes' ? 'active' : ''}`}
            onClick={() => selectSection('commandes')}
          >
            <span className="nav-item-label">
              <Inbox size={15} />
              <span>{translateStatic("Mes Commandes (")}{commandes.length})</span>
            </span>
          </button>
          <button
            type="button"
            className={`nav-item-btn ${section === 'factures' ? 'active' : ''}`}
            onClick={() => selectSection('factures')}
          >
            <span className="nav-item-label">
              <Receipt size={15} />
              <span>{translateStatic("Mes Factures (")}{factures.length})</span>
            </span>
          </button>
          <button
            type="button"
            className={`nav-item-btn ${section === 'situation' ? 'active' : ''}`}
            onClick={() => selectSection('situation')}
          >
            <span className="nav-item-label">
              <BarChart3 size={15} />
              <span>{translateStatic("Situation de Compte")}</span>
            </span>
          </button>
        </div>
        <div className="sidebar-footer">
          {profile && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700 }}>{profile.nom}</div>
              <div style={{ color: 'var(--muted)' }}>
                {profile.code} {" "}{translateStatic("• Tarif :")}{" "}{(profile.niveau_prix || 'detail').toUpperCase()}
              </div>
              <div style={{ marginTop: 4, color: 'var(--orange)', fontWeight: 700 }}>
                {translateStatic("Solde :")}{" "}{fmtDA(profile.solde)}
              </div>
              {Number(profile.plafond_credit || 0) > 0 && (() => {
                const pct = Math.round(
                  (profile.solde / Number(profile.plafond_credit)) * 100
                );
                const over = profile.solde > Number(profile.plafond_credit);
                return (
                  <div style={{ marginTop: 4, fontSize: 11, color: over ? 'var(--red)' : 'var(--muted)' }}>
                    {translateStatic("Plafond :")}{" "}{fmtDA(profile.plafond_credit)} ({pct}%)
                  </div>
                );
              })()}
            </div>
          )}
          <button
            type="button"
            className="btn btn-red"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={onLogout}
          >
            <LogOut size={14} />
            <span>{translateStatic("Déconnexion")}</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        {err && <div className="alert-box alert-error">{err}</div>}
        {msg && <div className="alert-box alert-success">{msg}</div>}

        {section === 'catalogue' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">
                  <Package size={20} />
                  <span>{translateStatic("Catalogue Tarifs Personnalisés")}</span>
                </h2>
                <p className="page-subtitle">
                  {translateStatic("Les prix affichés incluent automatiquement votre niveau et vos prix spéciaux")}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="input"
                  placeholder={translateStatic("Rechercher produit...")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            {Object.keys(panier).length > 0 && (
              <div className="card" style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <strong>{translateStatic("Panier en cours :")}</strong>{' '}
                    {Object.keys(panier).length} {" "}{translateStatic("produit(s) — Total estimé :")}{' '}
                    <strong style={{ color: 'var(--green)' }}>{fmtDA(totalPanier)}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      className="input"
                      placeholder={translateStatic("Observations livraison...")}
                      value={obs}
                      onChange={(e) => setObs(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-green"
                      onClick={passerCommande}
                      disabled={submittingOrder}
                    >
                      <CheckCircle2 size={15} />
                      <span>
                        {submittingOrder
                          ? translateStatic("Envoi en cours...")
                          : translateStatic("Envoyer la commande")}
                      </span>
                    </button>
                  </div>
                </div>
                {profile &&
                  Number(profile.plafond_credit || 0) > 0 &&
                  profile.solde + totalPanier > Number(profile.plafond_credit) && (
                    <div
                      className={`alert-box ${
                        profile.bloquer_si_depasse ? 'alert-error' : 'alert-warn'
                      }`}
                      style={{ marginTop: 10, marginBottom: 0 }}
                    >
                      {profile.bloquer_si_depasse
                        ? '🚫 Plafond de crédit dépassé : '
                        : '⚠️ Avertissement plafond de crédit : '}
                      {translateStatic("solde projeté")}{' '}
                      <strong>{fmtDA(profile.solde + totalPanier)}</strong> {" "}{translateStatic("> plafond")}{' '}
                      <strong>{fmtDA(profile.plafond_credit)}</strong>
                      {profile.bloquer_si_depasse
                        ? ' — commande bloquée jusqu’à régularisation.'
                        : '.'}
                    </div>
                  )}
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Code")}</th>
                    <th>{translateStatic("Désignation")}</th>
                    <th>{translateStatic("Unité")}</th>
                    <th>{translateStatic("Cond.")}</th>
                    <th>{translateStatic("Prix Unitaire (Pièce)")}</th>
                    <th>{translateStatic("Stock Dispo")}</th>
                    <th>{translateStatic("Qté (Colis)")}</th>
                  </tr>
                </thead>
                <tbody>
                  {produits
                    .filter(
                      (p) =>
                        !search ||
                        p.designation.toLowerCase().includes(search.toLowerCase()) ||
                        p.code.toLowerCase().includes(search.toLowerCase())
                    )
                    .map((p) => (
                      <tr key={p.id}>
                        <td>{p.code}</td>
                        <td>{p.designation}</td>
                        <td>{p.unite}</td>
                        <td>{translateStatic("x")}{p.facteur_conversion}</td>
                        <td style={{ fontWeight: 700, color: 'var(--green)' }}>
                          {fmtDA(p.prix_unitaire)}
                        </td>
                        <td>{p.stock_actuel} {" "}{translateStatic("pcs")}</td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            className="input"
                            style={{ width: 80 }}
                            value={panier[p.id] || ''}
                            placeholder="0"
                            onChange={(e) => setQty(p.id, Number(e.target.value))}
                          />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {section === 'commandes' && (
          <>
            <div className="page-header">
              <h2 className="page-title">
                <Inbox size={20} />
                <span>{translateStatic("Mes Commandes Portail")}</span>
              </h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Numéro")}</th>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("Statut")}</th>
                    <th>{translateStatic("Expiration réservation")}</th>
                    <th>{translateStatic("Montant Total")}</th>
                    <th>{translateStatic("Observations")}</th>
                  </tr>
                </thead>
                <tbody>
                  {commandes.map((c) => (
                    <tr key={c.id}>
                      <td>{c.numero}</td>
                      <td>{c.date_commande}</td>
                      <td>
                        <span
                          className={`badge ${
                            typeof c.statut === 'string' && c.statut.startsWith('Validée')
                              ? 'badge-green'
                              : c.statut === 'Refusée' || c.statut === 'Expirée' || c.statut === 'Annulée'
                                ? 'badge-red'
                                : c.statut === 'Livrée'
                                  ? 'badge-green'
                                  : c.statut === 'En préparation' || c.statut === 'Expédiée'
                                    ? 'badge-blue'
                                    : 'badge-orange'
                          }`}
                        >
                          {typeof c.statut === 'string' ? c.statut : translateStatic("Inconnu")}
                        </span>
                      </td>
                      <td>
                        {c.reservation_expire_a && ['En attente', 'Expirée'].includes(c.statut)
                          ? new Date(c.reservation_expire_a).toLocaleString()
                          : '—'}
                      </td>
                      <td>{fmtDA(c.montant_total)}</td>
                      <td>{c.observations || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {section === 'factures' && (
          <>
            <div className="page-header">
              <h2 className="page-title">
                <Receipt size={20} />
                <span>{translateStatic("Mes Factures")}</span>
              </h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Numéro")}</th>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("HT")}</th>
                    <th>{translateStatic("TVA")}</th>
                    <th>{translateStatic("Total TTC")}</th>
                    <th>{translateStatic("Statut")}</th>
                  </tr>
                </thead>
                <tbody>
                  {factures.map((f) => (
                    <tr key={f.id}>
                      <td>{f.numero}</td>
                      <td>{f.date_facture}</td>
                      <td>{fmtDA(f.total_ht)}</td>
                      <td>{f.tva}%</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(f.total_ttc)}</td>
                      <td>
                        <span className="badge badge-blue">{f.statut}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {section === 'situation' && situation && (
          <>
            <div className="page-header">
              <h2 className="page-title">
                <BarChart3 size={20} />
                <span>{translateStatic("Relevé de Situation")}</span>
              </h2>
              <div className="badge badge-orange" style={{ fontSize: 14, padding: '6px 12px' }}>
                {translateStatic("Solde Final :")}{" "}{fmtDA(situation.solde_final)}
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("Document")}</th>
                    <th>{translateStatic("Libellé")}</th>
                    <th>{translateStatic("Débit")}</th>
                    <th>{translateStatic("Crédit")}</th>
                    <th>{translateStatic("Solde")}</th>
                  </tr>
                </thead>
                <tbody>
                  {situation.lignes.map((l: any, idx: number) => (
                    <tr key={idx}>
                      <td>{l.date}</td>
                      <td>{l.numero}</td>
                      <td>{l.libelle}</td>
                      <td>{l.debit > 0 ? fmtDA(l.debit) : '—'}</td>
                      <td>{l.credit > 0 ? fmtDA(l.credit) : '—'}</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(l.solde)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
