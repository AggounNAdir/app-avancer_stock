import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Users, Calendar, Clock, DollarSign, AlertTriangle, TrendingUp,
  UserCheck, FileSpreadsheet, Target, Briefcase, RefreshCw
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

interface DashboardStats {
  totalEmployes: number;
  employesActifs: number;
  congesEnAttente: number;
  congesCeMois: number;
  pointagesAujourdhui: number;
  employesParDept: { departement: string; count: string }[];
  alertesPaie: number;
}

export function RHDashboardPage({ token }: { token: string }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<DashboardStats>('/api/bureau/rh/dashboard', { token });
      setStats(data);
      setLastRefresh(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement dashboard RH');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [token]);

  const formatNumber = (n: number) => n.toLocaleString('fr-FR');

  if (loading && !stats) {
    return (
      <div className="card" style={{textAlign: 'center', padding: 60}}>
        <div className="spinner" style={{margin: '0 auto 16px'}}></div>
        <p>{translateStatic("Chargement du tableau de bord RH...")}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert-box alert-error">
        {error}
        <button className="btn btn-muted" style={{marginLeft: 12}} onClick={load}>
          <RefreshCw size={14} strokeWidth={1.8} /> {" "}{translateStatic("Réessayer")}
        </button>
      </div>
    );
  }

  const s = stats || {
    totalEmployes: 0, employesActifs: 0, congesEnAttente: 0,
    congesCeMois: 0, pointagesAujourdhui: 0,
    employesParDept: [], alertesPaie: 0
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title"><Briefcase size={20} strokeWidth={1.9} /> {" "}{translateStatic("Tableau de Bord RH")}</h2>
          <p className="page-subtitle">{translateStatic("Vue d'ensemble des ressources humaines : effectifs, congés, pointages, paie.")}</p>
        </div>
        <div style={{display: 'flex', gap: 8, alignItems: 'center'}}>
          {lastRefresh && (
            <span style={{fontSize: 12, color: 'var(--muted)'}}>
              {translateStatic("Dernière mise à jour :")} {lastRefresh.toLocaleTimeString('fr-FR')}
            </span>
          )}
          <button className="btn" onClick={load} disabled={loading}>
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}
          </button>
        </div>
      </div>

      {/* KPIs Principaux */}
      <div className="kpi-grid" style={{ marginBottom: 24 }}>
        <div className="card kpi-card" style={{borderLeft: '4px solid var(--accent)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
            <div className="kpi-icon" style={{background: 'rgba(59, 130, 246, 0.2)'}}><Users size={24} strokeWidth={1.8} style={{color: 'var(--accent)'}} /></div>
            <div>
              <div className="kpi-label">{translateStatic("Total Employés")}</div>
              <div className="kpi-value">{formatNumber(s.totalEmployes || 0)}</div>
            </div>
          </div>
        </div>

        <div className="card kpi-card" style={{borderLeft: '4px solid var(--green)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
            <div className="kpi-icon" style={{background: 'rgba(34, 197, 94, 0.2)'}}><UserCheck size={24} strokeWidth={1.8} style={{color: 'var(--green)'}} /></div>
            <div>
              <div className="kpi-label">{translateStatic("Employés Actifs")}</div>
              <div className="kpi-value">{formatNumber(s.employesActifs || 0)}</div>
            </div>
          </div>
        </div>

        <div className="card kpi-card" style={{borderLeft: '4px solid var(--orange)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
            <div className="kpi-icon" style={{background: 'rgba(249, 115, 22, 0.2)'}}><Calendar size={24} strokeWidth={1.8} style={{color: 'var(--orange)'}} /></div>
            <div>
              <div className="kpi-label">{translateStatic("Congés en Attente")}</div>
              <div className="kpi-value" style={{color: 'var(--orange)'}}>{formatNumber(s.congesEnAttente || 0)}</div>
            </div>
          </div>
        </div>

        <div className="card kpi-card" style={{borderLeft: '4px solid var(--blue)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
            <div className="kpi-icon" style={{background: 'rgba(59, 130, 246, 0.2)'}}><Calendar size={24} strokeWidth={1.8} style={{color: 'var(--blue)'}} /></div>
            <div>
              <div className="kpi-label">{translateStatic("Congés Ce Mois")}</div>
              <div className="kpi-value">{formatNumber(s.congesCeMois || 0)}</div>
            </div>
          </div>
        </div>

        <div className="card kpi-card" style={{borderLeft: '4px solid var(--purple)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
            <div className="kpi-icon" style={{background: 'rgba(168, 85, 247, 0.2)'}}><Clock size={24} strokeWidth={1.8} style={{color: 'var(--purple)'}} /></div>
            <div>
              <div className="kpi-label">{translateStatic("Pointages Aujourd'hui")}</div>
              <div className="kpi-value">{formatNumber(s.pointagesAujourdhui || 0)}</div>
            </div>
          </div>
        </div>

        <div className="card kpi-card" style={{borderLeft: '4px solid var(--red)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
            <div className="kpi-icon" style={{background: 'rgba(239, 68, 68, 0.2)'}}><AlertTriangle size={24} strokeWidth={1.8} style={{color: 'var(--red)'}} /></div>
            <div>
              <div className="kpi-label">{translateStatic("Alertes Paie")}</div>
              <div className="kpi-value" style={{color: 'var(--red)'}}>{formatNumber(s.alertesPaie || 0)}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Graphiques / Répartition */}
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: 16, marginBottom: 24}}>
        {/* Employés par département */}
        <div className="card">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16}}>
            <h3 style={{margin: 0, display: 'flex', alignItems: 'center', gap: 8}}>
              <Briefcase size={18} strokeWidth={1.8} style={{color: 'var(--accent)'}} />
              {translateStatic("Répartition par Département")}
            </h3>
          </div>
          {s.employesParDept && s.employesParDept.length > 0 ? (
            <div style={{maxHeight: 300, overflow: 'auto'}}>
              {s.employesParDept.map((dept, idx) => {
                const total = s.totalEmployes || 1;
                const pct = ((Number(dept.count) / total) * 100).toFixed(1);
                return (
                  <div key={dept.departement} style={{marginBottom: 12}}>
                    <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 13}}>
                      <span style={{fontWeight: 600}}>{dept.departement}</span>
                      <span style={{color: 'var(--muted)'}}>{dept.count} {translateStatic("employés")} ({pct}%)</span>
                    </div>
                    <div style={{height: 8, background: 'var(--bg-secondary)', borderRadius: 4, overflow: 'hidden'}}>
                      <div style={{
                        height: '100%',
                        width: `${pct}%`,
                        background: `linear-gradient(90deg, var(--accent), var(--blue))`,
                        borderRadius: 4,
                        transition: 'width 0.5s ease'
                      }}></div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p style={{color: 'var(--muted)', textAlign: 'center', padding: 40}}>{translateStatic("Aucune donnée de département")}</p>
          )}
        </div>

        {/* Alertes & Actions */}
        <div className="card">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16}}>
            <h3 style={{margin: 0, display: 'flex', alignItems: 'center', gap: 8}}>
              <AlertTriangle size={18} strokeWidth={1.8} style={{color: 'var(--orange)'}} />
              {translateStatic("Alertes & Actions Requises")}
            </h3>
          </div>
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
            <div className="card" style={{background: s.alertesPaie > 0 ? 'rgba(239, 68, 68, 0.1)' : 'rgba(34, 197, 94, 0.1)', border: s.alertesPaie > 0 ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(34, 197, 94, 0.3)'}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8}}>
                <DollarSign size={18} strokeWidth={1.8} style={{color: s.alertesPaie > 0 ? 'var(--red)' : 'var(--green)'}} />
                <span style={{fontWeight: 600}}>{translateStatic("Salaires non définis")}</span>
              </div>
              <div style={{fontSize: 24, fontWeight: 700, color: s.alertesPaie > 0 ? 'var(--red)' : 'var(--green)'}}>{s.alertesPaie || 0}</div>
              <p style={{fontSize: 12, color: 'var(--muted)', marginTop: 4}}>
                {s.alertesPaie > 0
                  ? translateStatic("Employés actifs sans salaire de base")
                  : translateStatic("Tous les employés ont un salaire")}
              </p>
            </div>

            <div className="card" style={{background: s.congesEnAttente > 0 ? 'rgba(249, 115, 22, 0.1)' : 'rgba(34, 197, 94, 0.1)', border: s.congesEnAttente > 0 ? '1px solid rgba(249, 115, 22, 0.3)' : '1px solid rgba(34, 197, 94, 0.3)'}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8}}>
                <Calendar size={18} strokeWidth={1.8} style={{color: s.congesEnAttente > 0 ? 'var(--orange)' : 'var(--green)'}} />
                <span style={{fontWeight: 600}}>{translateStatic("Congés en attente")}</span>
              </div>
              <div style={{fontSize: 24, fontWeight: 700, color: s.congesEnAttente > 0 ? 'var(--orange)' : 'var(--green)'}}>{s.congesEnAttente || 0}</div>
              <p style={{fontSize: 12, color: 'var(--muted)', marginTop: 4}}>
                {s.congesEnAttente > 0
                  ? translateStatic("Demandes à valider ou refuser")
                  : translateStatic("Aucune demande en attente")}
              </p>
            </div>

            <div className="card" style={{background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.3)'}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8}}>
                <Clock size={18} strokeWidth={1.8} style={{color: 'var(--accent)'}} />
                <span style={{fontWeight: 600}}>{translateStatic("Pointages du jour")}</span>
              </div>
              <div style={{fontSize: 24, fontWeight: 700, color: 'var(--accent)'}}>{s.pointagesAujourdhui || 0}</div>
              <p style={{fontSize: 12, color: 'var(--muted)', marginTop: 4}}>
                {translateStatic("Présences enregistrées aujourd'hui")}
              </p>
            </div>

            <div className="card" style={{background: 'rgba(168, 85, 247, 0.1)', border: '1px solid rgba(168, 85, 247, 0.3)'}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8}}>
                <Calendar size={18} strokeWidth={1.8} style={{color: 'var(--purple)'}} />
                <span style={{fontWeight: 600}}>{translateStatic("Congés ce mois")}</span>
              </div>
              <div style={{fontSize: 24, fontWeight: 700, color: 'var(--purple)'}}>{s.congesCeMois || 0}</div>
              <p style={{fontSize: 12, color: 'var(--muted)', marginTop: 4}}>
                {translateStatic("Employés en congé validé ce mois")}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Accès rapides aux modules RH */}
      <div className="card">
        <h3 style={{margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: 8}}>
          <Target size={18} strokeWidth={1.8} style={{color: 'var(--accent)'}} />
          {translateStatic("Accès Rapides Modules RH")}
        </h3>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12}}>
          <button className="btn" style={{padding: 16, textAlign: 'left', justifyContent: 'flex-start', height: 'auto', border: '1px solid var(--border)', background: 'var(--bg-secondary)'}}
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'rh_employes' }))}>
            <div style={{display: 'flex', alignItems: 'center', gap: 10}}>
              <div className="kpi-icon" style={{background: 'rgba(59, 130, 246, 0.2)'}}><Users size={20} strokeWidth={1.8} style={{color: 'var(--accent)'}} /></div>
              <div>
                <div style={{fontWeight: 600}}>{translateStatic("Employés")}</div>
                <div style={{fontSize: 12, color: 'var(--muted)'}}>{s.totalEmployes || 0} {translateStatic("fiches")}</div>
              </div>
            </div>
          </button>

          <button className="btn" style={{padding: 16, textAlign: 'left', justifyContent: 'flex-start', height: 'auto', border: '1px solid var(--border)', background: 'var(--bg-secondary)'}}
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'rh_conges' }))}>
            <div style={{display: 'flex', alignItems: 'center', gap: 10}}>
              <div className="kpi-icon" style={{background: 'rgba(249, 115, 22, 0.2)'}}><Calendar size={20} strokeWidth={1.8} style={{color: 'var(--orange)'}} /></div>
              <div>
                <div style={{fontWeight: 600}}>{translateStatic("Congés & Absences")}</div>
                <div style={{fontSize: 12, color: 'var(--muted)'}}>{s.congesEnAttente || 0} {translateStatic("en attente")}</div>
              </div>
            </div>
          </button>

          <button className="btn" style={{padding: 16, textAlign: 'left', justifyContent: 'flex-start', height: 'auto', border: '1px solid var(--border)', background: 'var(--bg-secondary)'}}
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'rh_pointages' }))}>
            <div style={{display: 'flex', alignItems: 'center', gap: 10}}>
              <div className="kpi-icon" style={{background: 'rgba(168, 85, 247, 0.2)'}}><Clock size={20} strokeWidth={1.8} style={{color: 'var(--purple)'}} /></div>
              <div>
                <div style={{fontWeight: 600}}>{translateStatic("Pointages & Heures")}</div>
                <div style={{fontSize: 12, color: 'var(--muted)'}}>{s.pointagesAujourdhui || 0} {translateStatic("aujourd'hui")}</div>
              </div>
            </div>
          </button>

          <button className="btn" style={{padding: 16, textAlign: 'left', justifyContent: 'flex-start', height: 'auto', border: '1px solid var(--border)', background: 'var(--bg-secondary)'}}
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'rh_paie' }))}>
            <div style={{display: 'flex', alignItems: 'center', gap: 10}}>
              <div className="kpi-icon" style={{background: 'rgba(34, 197, 94, 0.2)'}}><DollarSign size={20} strokeWidth={1.8} style={{color: 'var(--green)'}} /></div>
              <div>
                <div style={{fontWeight: 600}}>{translateStatic("Paie & Export")}</div>
                <div style={{fontSize: 12, color: 'var(--muted)'}}>{s.alertesPaie > 0 ? translateStatic('⚠ Alertes') : translateStatic('Prêt')}</div>
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Tendances (placeholder pour futures implémentations) */}
      <div className="card">
        <h3 style={{margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: 8}}>
          <TrendingUp size={18} strokeWidth={1.8} style={{color: 'var(--accent)'}} />
          {translateStatic("Indicateurs Clés (Prochaines Évolutions)")}
        </h3>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 12, fontSize: 13, color: 'var(--muted)'}}>
          <div className="card" style={{padding: 12}}><strong>{translateStatic("Taux d'absentéisme")}</strong><br/>— <em>{translateStatic("Calcul automatique à venir")}</em></div>
          <div className="card" style={{padding: 12}}><strong>{translateStatic("Coût moyen par employé")}</strong><br/>— <em>{translateStatic("Nécessite module paie complet")}</em></div>
          <div className="card" style={{padding: 12}}><strong>{translateStatic("Turnover (12 mois)")}</strong><br/>— <em>{translateStatic("Basé sur statuts Démissionné/Licencié")}</em></div>
          <div className="card" style={{padding: 12}}><strong>{translateStatic("Heures sup moyennes")}</strong><br/>— <em>{translateStatic("Depuis module pointages")}</em></div>
          <div className="card" style={{padding: 12}}><strong>{translateStatic("Ancienneté moyenne")}</strong><br/>— <em>{translateStatic("Depuis date_embauche")}</em></div>
          <div className="card" style={{padding: 12}}><strong>{translateStatic("Congés restants moy.")}</strong><br/>— <em>{translateStatic("Depuis soldes_conges")}</em></div>
        </div>
      </div>
    </>
  );
}