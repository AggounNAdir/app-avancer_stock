import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Briefcase,
  CheckCircle2,
  LogOut,
  MapPin,
  Package,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

type Section =
  | 'accueil'
  | 'vente'
  | 'stock'
  | 'clients'
  | 'chargements'
  | 'retours'
  | 'versements'
  | 'tournee';

interface Produit {
  id: number;
  code: string;
  designation: string;
  unite: string;
  facteur_conversion: number;
  prix_unitaire?: number | null;
}

interface StockItem extends Produit {
  quantite_colis: number;
  quantite_pieces: number;
  suivi_lots: boolean;
  lots: { numero_lot: string; date_expiration: string; quantite: number }[];
}

interface LigneChargementForm {
  produit_id: number;
  quantite_colis: number;
  quantite_pieces: number;
}

interface Client {
  id: number;
  code: string;
  nom: string;
  adresse?: string;
  tel?: string;
  solde: number;
}

interface PortalSummary {
  vendeur: { code: string; nom: string };
  nombre_ventes: number;
  montant_ventes: number;
  recettes_a_remettre: number;
  demandes_chargement: number;
  demandes_retour: number;
}

interface SellerSale {
  id: number;
  numero: string;
  date_bon: string;
  client_nom: string;
  total_ttc: number;
  montant_verse: number;
  reste_payer: number;
  statut: string;
  lignes: { designation: string; quantite: number }[];
}

const sections: { key: Section; label: string; icon: typeof Package }[] = [
  { key: 'accueil', label: 'Accueil', icon: Briefcase },
  { key: 'vente', label: 'Nouvelle vente', icon: ShoppingCart },
  { key: 'stock', label: 'Stock camion', icon: Package },
  { key: 'clients', label: 'Mes clients', icon: Users },
  { key: 'chargements', label: 'Chargements', icon: Truck },
  { key: 'retours', label: 'Retours', icon: RotateCcw },
  { key: 'versements', label: 'Remises de recette', icon: Wallet },
  { key: 'tournee', label: 'Tournée & pointages', icon: MapPin },
];

export function PortalVendeurView({
  token,
  onLogout,
}: {
  token: string;
  onLogout: () => void;
}) {
  const [section, setSection] = useState<Section>('accueil');
  const [summary, setSummary] = useState<PortalSummary | null>(null);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [catalogue, setCatalogue] = useState<Produit[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [sales, setSales] = useState<SellerSale[]>([]);
  const [chargements, setChargements] = useState<any[]>([]);
  const [retours, setRetours] = useState<any[]>([]);
  const [versements, setVersements] = useState<any>({ disponibles: 0, versements: [] });
  const [tournee, setTournee] = useState<any>({ clients: [], prospects: [], pointages: [] });
  const [clientId, setClientId] = useState('');
  const [produitId, setProduitId] = useState('');
  const [quantite, setQuantite] = useState('1');
  const [lignes, setLignes] = useState<{ produit_id: number; quantite: number }[]>([]);
  const [lignesChargement, setLignesChargement] = useState<LigneChargementForm[]>([]);
  const [modeQuantiteChargement, setModeQuantiteChargement] = useState<'colis' | 'pieces'>('pieces');
  const [montantRecu, setMontantRecu] = useState('');
  const [modeReglement, setModeReglement] = useState('Espèces');
  const [observations, setObservations] = useState('');
  const [motifRetour, setMotifRetour] = useState('');
  const [montantRemise, setMontantRemise] = useState('');
  const [modeRemise, setModeRemise] = useState('Espèces');
  const [visite, setVisite] = useState('');
  const [targetId, setTargetId] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pendingSaleKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadAll = async () => {
    const [me, stockData, clientsData, salesData, chargeData, returnData, paymentData, tourData, catalogueData] =
      await Promise.all([
        apiFetch<PortalSummary>('/api/portal/vendeur/me', { token }),
        apiFetch<StockItem[]>('/api/portal/vendeur/stock', { token }),
        apiFetch<Client[]>('/api/portal/vendeur/clients', { token }),
        apiFetch<SellerSale[]>('/api/portal/vendeur/ventes', { token }),
        apiFetch<any[]>('/api/portal/vendeur/chargements', { token }),
        apiFetch<any[]>('/api/portal/vendeur/retours', { token }),
        apiFetch<any>('/api/portal/vendeur/versements', { token }),
        apiFetch<any>('/api/portal/vendeur/tournee', { token }),
        apiFetch<Produit[]>(
          `/api/portal/vendeur/catalogue${clientId ? `?client_id=${encodeURIComponent(clientId)}` : ''}`,
          { token }
        ),
      ]);
    setSummary(me);
    setStock(stockData);
    setClients(clientsData);
    setSales(salesData);
    setChargements(chargeData);
    setRetours(returnData);
    setVersements(paymentData);
    setTournee(tourData);
    setCatalogue(catalogueData);
  };

  useEffect(() => {
    loadAll().catch((err) => setError(err instanceof Error ? err.message : 'Erreur de chargement'));
  }, [token]);

  useEffect(() => {
    if (!clientId) return;
    apiFetch<Produit[]>(`/api/portal/vendeur/catalogue?client_id=${clientId}`, { token })
      .then(setCatalogue)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur catalogue'));
  }, [clientId, token]);

  const productById = useMemo(
    () => new Map([...stock, ...catalogue].map((item) => [item.id, item])),
    [catalogue, stock]
  );
  const totalVente = lignes.reduce((total, ligne) => {
    const produit = productById.get(ligne.produit_id);
    return total + ligne.quantite * Number(produit?.prix_unitaire || 0);
  }, 0);
  const titre = sections.find((item) => item.key === section)?.label || 'Portail vendeur';

  const notify = async (action: () => Promise<unknown>, success: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(success);
      try {
        await loadAll();
      } catch (err) {
        setError(
          `Opération enregistrée, mais l’actualisation a échoué : ${
            err instanceof Error ? err.message : 'erreur inconnue'
          }`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const addLine = () => {
    const id = Number(produitId);
    const qte = Number(quantite);
    if (!id || !Number.isFinite(qte) || qte <= 0) {
      setError('Choisissez un produit et une quantité valide.');
      return;
    }
    if (section === 'chargements') {
      setLignesChargement((prev) => {
        const current = prev.find((line) => line.produit_id === id);
        const colis = modeQuantiteChargement === 'colis' ? qte : 0;
        const pieces = modeQuantiteChargement === 'pieces' ? qte : 0;
        return current
          ? prev.map((line) =>
              line.produit_id === id
                ? {
                    ...line,
                    quantite_colis: line.quantite_colis + colis,
                    quantite_pieces: line.quantite_pieces + pieces,
                  }
                : line
            )
          : [...prev, { produit_id: id, quantite_colis: colis, quantite_pieces: pieces }];
      });
      setProduitId('');
      setQuantite('1');
      setError(null);
      return;
    }
    setLignes((prev) => {
      const current = prev.find((line) => line.produit_id === id);
      return current
        ? prev.map((line) =>
            line.produit_id === id ? { ...line, quantite: line.quantite + qte } : line
          )
        : [...prev, { produit_id: id, quantite: qte }];
    });
    setProduitId('');
    setQuantite('1');
    setError(null);
  };

  const submitSale = () =>
    notify(
      async () => {
        if (!clientId || lignes.length === 0) throw new Error('Choisissez un client et au moins un produit.');
        const saleBody = {
          client_id: Number(clientId),
          lignes: lignes.map((line) => ({
            ...line,
            prix_unitaire: productById.get(line.produit_id)?.prix_unitaire,
          })),
          ...(montantRecu !== '' ? { montant_recu: Number(montantRecu) } : {}),
          mode_reglement: modeReglement,
          observations,
        };
        const fingerprint = JSON.stringify(saleBody);
        const pending = pendingSaleKeyRef.current;
        const idempotencyKey =
          pending?.fingerprint === fingerprint
            ? pending.key
            : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        pendingSaleKeyRef.current = { fingerprint, key: idempotencyKey };
        await apiFetch('/api/portal/vendeur/ventes', {
          method: 'POST',
          token,
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(saleBody),
        });
        pendingSaleKeyRef.current = null;
        setLignes([]);
        setMontantRecu('');
        setObservations('');
      },
      'Vente enregistrée et stock camion mis à jour.'
    );

  const submitLoad = () =>
    notify(
      async () => {
        if (lignesChargement.length === 0) throw new Error('Ajoutez au moins un produit.');
        await apiFetch('/api/portal/vendeur/chargements', {
          method: 'POST',
          token,
          body: JSON.stringify({
            lignes: lignesChargement,
            observations,
          }),
        });
        setLignesChargement([]);
        setObservations('');
      },
      'Demande de chargement envoyée au bureau.'
    );

  const submitReturn = () =>
    notify(
      async () => {
        if (lignes.length === 0 || !motifRetour.trim()) {
          throw new Error('Ajoutez des produits et indiquez le motif du retour.');
        }
        await apiFetch('/api/portal/vendeur/retours', {
          method: 'POST',
          token,
          body: JSON.stringify({
            motif: motifRetour,
            lignes: lignes.map((line) => ({
              produit_id: line.produit_id,
              quantite_pieces: line.quantite,
            })),
          }),
        });
        setLignes([]);
        setMotifRetour('');
      },
      'Demande de retour transmise au bureau.'
    );

  const submitRemittance = () =>
    notify(
      async () => {
        await apiFetch('/api/portal/vendeur/versements', {
          method: 'POST',
          token,
          body: JSON.stringify({ montant: Number(montantRemise), mode: modeRemise }),
        });
        setMontantRemise('');
      },
      'Remise de recette envoyée au bureau pour validation.'
    );

  const submitPointage = () =>
    notify(
      async () => {
        if (!visite.trim() && !targetId) throw new Error('Indiquez le client ou prospect visité.');
        await apiFetch('/api/portal/vendeur/pointages', {
          method: 'POST',
          token,
          body: JSON.stringify({
            nom_client:
              visite ||
              (targetId.startsWith('client:')
                ? tournee.clients.find((item: any) => `client:${item.id}` === targetId)?.nom
                : tournee.prospects.find((item: any) => `prospect:${item.id}` === targetId)?.nom),
            ...(targetId.startsWith('client:')
              ? { client_id: Number(targetId.slice('client:'.length)) }
              : {}),
            ...(targetId.startsWith('prospect:')
              ? { prospect_id: Number(targetId.slice('prospect:'.length)) }
              : {}),
            latitude,
            longitude,
            observations,
          }),
        });
        setVisite('');
        setTargetId('');
        setObservations('');
      },
      'Pointage enregistré.'
    );

  const nav = (
    <nav className="seller-nav" aria-label="Navigation vendeur">
      {sections.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          className={section === key ? 'seller-nav-item active' : 'seller-nav-item'}
          onClick={() => {
            setSection(key);
            setMessage(null);
            setError(null);
          }}
        >
          <Icon size={18} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <div className="seller-portal">
      <header className="seller-header">
        <div>
          <strong>OFFIC EXPRESS</strong>
          <span>{summary?.vendeur.nom || 'Espace vendeur'}</span>
        </div>
        <button type="button" className="btn btn-muted" onClick={onLogout}>
          <LogOut size={16} /> Déconnexion
        </button>
      </header>
      {nav}
      <main className="seller-content">
        <h1>{titre}</h1>
        {error && <div className="alert-box alert-error" role="alert">{error}</div>}
        {message && <div className="alert-box alert-success" role="status">{message}</div>}

        {section === 'accueil' && (
          <>
            <p className="page-subtitle">
              Bonjour {summary?.vendeur.nom}. Voici votre activité et vos tâches en cours.
            </p>
            <div className="seller-kpis">
              <article><span>Ventes</span><strong>{summary?.nombre_ventes || 0}</strong></article>
              <article><span>Montant vendu</span><strong>{fmtDA(summary?.montant_ventes)}</strong></article>
              <article><span>Recettes à remettre</span><strong>{fmtDA(summary?.recettes_a_remettre)}</strong></article>
              <article><span>Demandes en attente</span><strong>{(summary?.demandes_chargement || 0) + (summary?.demandes_retour || 0)}</strong></article>
            </div>
            <div className="seller-card">
              <h2>Raccourcis</h2>
              <div className="seller-actions">
                {sections.slice(1).map(({ key, label, icon: Icon }) => (
                  <button key={key} type="button" className="btn btn-secondary" onClick={() => setSection(key)}>
                    <Icon size={16} /> {label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {section === 'stock' && (
          <div className="seller-card">
            <h2>Produits embarqués</h2>
            {stock.length === 0 ? <p>Aucun stock disponible dans votre camion.</p> : (
              <div className="seller-list">
                {stock.map((item) => (
                  <article key={item.id} className="seller-list-row">
                    <div><strong>{item.designation}</strong><small>{item.code} · {item.unite}</small></div>
                    <strong>{item.quantite_pieces} {item.unite}</strong>
                    {item.suivi_lots && item.lots.length > 0 && (
                      <small>{item.lots.map((lot) => `${lot.numero_lot} · ${lot.quantite} · exp. ${lot.date_expiration}`).join(' | ')}</small>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'clients' && (
          <div className="seller-card">
            <h2>Clients affectés</h2>
            {clients.map((client) => (
              <article className="seller-list-row" key={client.id}>
                <div><strong>{client.nom}</strong><small>{client.code} · {client.tel || client.adresse || 'Coordonnées non renseignées'}</small></div>
                <span>Solde : {fmtDA(client.solde)}</span>
              </article>
            ))}
            {clients.length === 0 && <p>Aucun client ne vous est affecté.</p>}
            <h2 style={{ marginTop: 24 }}>Prospects affectés</h2>
            {(tournee.prospects || []).map((prospect: any) => (
              <article className="seller-list-row" key={`prospect-${prospect.id}`}>
                <div><strong>{prospect.nom}</strong><small>{prospect.code} · {prospect.tel || prospect.adresse || 'Coordonnées non renseignées'}</small></div>
                <span>{prospect.statut}</span>
              </article>
            ))}
            {tournee.prospects?.length === 0 && <p>Aucun prospect ne vous est affecté.</p>}
          </div>
        )}

        {(section === 'vente' || section === 'chargements' || section === 'retours') && (
          <div className="seller-card">
            <h2>{section === 'vente' ? 'Créer un bon de vente' : section === 'chargements' ? 'Demander un chargement' : 'Demander un retour'}</h2>
            {section === 'vente' && (
              <label className="seller-field">Client
                <select className="select" value={clientId} onChange={(event) => { setClientId(event.target.value); setLignes([]); }}>
                  <option value="">Sélectionner un client</option>
                  {clients.map((client) => <option key={client.id} value={client.id}>{client.code} — {client.nom}</option>)}
                </select>
              </label>
            )}
            {section !== 'retours' && (
              <div className="seller-line-entry">
                <label className="seller-field">Produit
                  <select className="select" value={produitId} onChange={(event) => {
                    const selectedId = event.target.value;
                    setProduitId(selectedId);
                    if (section === 'chargements') {
                      const selectedProduct = catalogue.find((item) => item.id === Number(selectedId));
                      setModeQuantiteChargement(
                        Number(selectedProduct?.facteur_conversion || 1) > 1 ? 'colis' : 'pieces'
                      );
                    }
                  }}>
                    <option value="">Sélectionner un produit</option>
                    {(section === 'vente' ? catalogue : catalogue).map((produit) => (
                      <option key={produit.id} value={produit.id}>
                        {produit.code} — {produit.designation}{produit.prix_unitaire ? ` · ${fmtDA(produit.prix_unitaire)}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {section === 'chargements' && Number(productById.get(Number(produitId))?.facteur_conversion || 1) > 1 && (
                  <label className="seller-field">Type de quantité
                    <select
                      className="select"
                      value={modeQuantiteChargement}
                      onChange={(event) => setModeQuantiteChargement(event.target.value as 'colis' | 'pieces')}
                    >
                      <option value="colis">Colis — {productById.get(Number(produitId))?.unite}</option>
                      <option value="pieces">Unités de base</option>
                    </select>
                  </label>
                )}
                <label className="seller-field">
                  {section === 'chargements'
                    ? modeQuantiteChargement === 'colis'
                      ? `Quantité (${productById.get(Number(produitId))?.unite || 'colis'})`
                      : Number(productById.get(Number(produitId))?.facteur_conversion || 1) > 1
                        ? 'Quantité (unités de base)'
                        : `Quantité (${productById.get(Number(produitId))?.unite || 'unité'})`
                    : 'Quantité (unités)'}
                  <input className="input" type="number" min="0.01" step="any" value={quantite} onChange={(event) => setQuantite(event.target.value)} />
                </label>
                <button type="button" className="btn btn-secondary" onClick={addLine}><Plus size={16} /> Ajouter</button>
                {section === 'chargements' && Number(productById.get(Number(produitId))?.facteur_conversion || 1) > 1 && (
                  <small className="seller-field">
                    1 {productById.get(Number(produitId))?.unite} = {productById.get(Number(produitId))?.facteur_conversion} unités de base
                  </small>
                )}
              </div>
            )}
            {section === 'retours' && (
              <>
                <label className="seller-field">Produit du camion
                  <select className="select" value={produitId} onChange={(event) => setProduitId(event.target.value)}>
                    <option value="">Sélectionner un produit</option>
                    {stock.map((produit) => <option key={produit.id} value={produit.id}>{produit.designation} · disponible {produit.quantite_pieces}</option>)}
                  </select>
                </label>
                <div className="seller-line-entry">
                  <label className="seller-field">Quantité (unités)
                    <input className="input" type="number" min="0.01" step="any" value={quantite} onChange={(event) => setQuantite(event.target.value)} />
                  </label>
                  <button type="button" className="btn btn-secondary" onClick={addLine}><Plus size={16} /> Ajouter</button>
                </div>
                <label className="seller-field">Motif du retour
                  <input className="input" value={motifRetour} onChange={(event) => setMotifRetour(event.target.value)} maxLength={300} />
                </label>
              </>
            )}
            {(section === 'chargements' ? lignesChargement.length > 0 : lignes.length > 0) && (
              <div className="seller-list">
                {section === 'chargements'
                  ? lignesChargement.map((line) => {
                      const produit = productById.get(line.produit_id);
                      return <article className="seller-list-row" key={line.produit_id}>
                        <span>
                          {produit?.designation || `Produit #${line.produit_id}`} ·{' '}
                          {[
                            line.quantite_colis > 0 && `${line.quantite_colis} ${produit?.unite || 'colis'}`,
                            line.quantite_pieces > 0 && `${line.quantite_pieces} unité(s) de base`,
                          ].filter(Boolean).join(' + ')}
                        </span>
                        <button type="button" className="btn btn-muted" onClick={() => setLignesChargement((prev) => prev.filter((item) => item.produit_id !== line.produit_id))}>Retirer</button>
                      </article>;
                    })
                  : lignes.map((line) => {
                      const produit = productById.get(line.produit_id);
                      return <article className="seller-list-row" key={line.produit_id}>
                        <span>{produit?.designation || `Produit #${line.produit_id}`} · {line.quantite}</span>
                        {section === 'vente' && <strong>{fmtDA(line.quantite * Number(produit?.prix_unitaire || 0))}</strong>}
                        <button type="button" className="btn btn-muted" onClick={() => setLignes((prev) => prev.filter((item) => item.produit_id !== line.produit_id))}>Retirer</button>
                      </article>;
                    })}
              </div>
            )}
            {section === 'vente' && (
              <>
                <p className="seller-total">Total indicatif : {fmtDA(totalVente)} hors TVA</p>
                <div className="seller-line-entry">
                  <label className="seller-field">Montant reçu (DA)
                    <input className="input" type="number" min="0" step="0.01" value={montantRecu} onChange={(event) => setMontantRecu(event.target.value)} placeholder="0 si vente à crédit" />
                  </label>
                  <label className="seller-field">Mode de règlement
                    <select className="select" value={modeReglement} onChange={(event) => setModeReglement(event.target.value)}>
                      <option>Espèces</option><option>Chèque</option><option>Virement</option>
                    </select>
                  </label>
                </div>
              </>
            )}
            {section !== 'retours' && <label className="seller-field">Observation
              <input className="input" value={observations} onChange={(event) => setObservations(event.target.value)} maxLength={500} />
            </label>}
            <button type="button" className="btn btn-primary" disabled={busy} onClick={section === 'vente' ? submitSale : section === 'chargements' ? submitLoad : submitReturn}>
              {busy ? 'Envoi...' : section === 'vente' ? 'Valider la vente' : section === 'chargements' ? 'Envoyer la demande' : 'Envoyer le retour'}
            </button>
          </div>
        )}

        {section === 'vente' && (
          <div className="seller-card">
            <h2>Historique des bons de vente</h2>
            {sales.map((sale) => (
              <article className="seller-list-row" key={sale.id}>
                <div>
                  <strong>{sale.numero} · {sale.client_nom}</strong>
                  <small>{sale.date_bon} · {sale.lignes.map((line) => `${line.designation} × ${line.quantite}`).join(', ')}</small>
                </div>
                <span>{fmtDA(sale.total_ttc)}</span>
                <small>Reçu {fmtDA(sale.montant_verse)} · Reste {fmtDA(sale.reste_payer)}</small>
                <strong>{sale.statut}</strong>
              </article>
            ))}
            {sales.length === 0 && <p>Aucun bon de vente pour le moment.</p>}
          </div>
        )}

        {section === 'chargements' && (
          <div className="seller-card">
            <h2>Historique des chargements</h2>
            {chargements.map((item) => <article className="seller-list-row" key={item.id}><span>{item.numero}</span><strong>{item.statut}</strong><small>{new Date(item.date_chargement).toLocaleString('fr-FR')}</small></article>)}
          </div>
        )}

        {section === 'retours' && (
          <div className="seller-card">
            <h2>Historique des retours</h2>
            {retours.map((item) => <article className="seller-list-row" key={item.id}><span>{item.numero} · {item.motif}</span><strong>{item.statut}</strong></article>)}
          </div>
        )}

        {section === 'versements' && (
          <>
            <div className="seller-card">
              <h2>Recettes disponibles : {fmtDA(versements.disponibles)}</h2>
              <div className="seller-line-entry">
                <label className="seller-field">Montant remis (DA)
                  <input className="input" type="number" min="0.01" max={versements.disponibles} step="0.01" value={montantRemise} onChange={(event) => setMontantRemise(event.target.value)} />
                </label>
                <label className="seller-field">Mode
                  <select className="select" value={modeRemise} onChange={(event) => setModeRemise(event.target.value)}>
                    <option>Espèces</option><option>Chèque</option><option>Virement</option>
                  </select>
                </label>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={submitRemittance}><ArrowDownToLine size={16} /> Remettre au bureau</button>
              </div>
            </div>
            <div className="seller-card">
              <h2>Historique des remises</h2>
              {(versements.versements || []).map((item: any) => <article className="seller-list-row" key={item.id}><span>{item.numero} · {fmtDA(item.montant)}</span><strong>{item.statut}</strong></article>)}
            </div>
          </>
        )}

        {section === 'tournee' && (
          <>
            <div className="seller-card">
              <h2>Enregistrer une visite</h2>
              <label className="seller-field">Client ou prospect visité
                <select className="select" value={targetId} onChange={(event) => { setTargetId(event.target.value); setVisite(''); }}>
                  <option value="">Sélectionner un client ou prospect</option>
                    {tournee.clients.map((item: any) => <option key={`c-${item.id}`} value={`client:${item.id}`}>{item.nom} · client</option>)}
                    {tournee.prospects.map((item: any) => <option key={`p-${item.id}`} value={`prospect:${item.id}`}>{item.nom} · prospect</option>)}
                </select>
              </label>
              <label className="seller-field">Client/prospect absent de la liste
                  <input className="input" value={visite} onChange={(event) => { setVisite(event.target.value); setTargetId(''); }} maxLength={120} />
              </label>
              <div className="seller-actions">
                <button type="button" className="btn btn-secondary" onClick={() => {
                  if (!navigator.geolocation) { setError('La géolocalisation n’est pas disponible.'); return; }
                  navigator.geolocation.getCurrentPosition(
                    (position) => { setLatitude(position.coords.latitude); setLongitude(position.coords.longitude); setError(null); },
                    () => setError('Impossible de récupérer votre position.')
                  );
                }}><MapPin size={16} /> {latitude === null ? 'Ajouter ma position' : 'Position ajoutée'}</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={submitPointage}><CheckCircle2 size={16} /> Enregistrer le pointage</button>
              </div>
            </div>
            <div className="seller-card">
              <h2>Derniers pointages</h2>
              {tournee.pointages.map((item: any) => <article className="seller-list-row" key={item.id}><span>{item.nom_client || item.code_client}</span><small>{new Date(item.date_pointage).toLocaleString('fr-FR')}</small><strong>{item.latitude !== null ? 'GPS' : ''}</strong></article>)}
            </div>
          </>
        )}
      </main>
      <footer className="seller-footer">
        <Receipt size={15} /> Les ventes sont immédiates. Les chargements, retours et remises restent soumis à validation du bureau.
      </footer>
    </div>
  );
}
