import { translateStatic } from '../i18n.tsx';
import React, { useState, useEffect } from 'react';
import { Settings, Shield, Download, Save, RefreshCw, Database } from 'lucide-react';
import { StoreData } from '../types';

interface ParametresViewProps {
  data: StoreData;
  onRefresh: () => void;
}

export const ParametresView: React.FC<ParametresViewProps> = ({ data, onRefresh }) => {
  const [backups, setBackups] = useState<any[]>([]);
  const [backupConfig, setBackupConfig] = useState(data.backup_config);
  const [profilDevis, setProfilDevis] = useState(data.profils_entreprise.devis);
  const [licenseKey, setLicenseKey] = useState(data.license.cle);
  const [baremesTimbre, setBaremesTimbre] = useState<any[]>([]);
  const [baremeError, setBaremeError] = useState('');
  const [baremeForm, setBaremeForm] = useState({
    date_effet: new Date().toISOString().slice(0, 10),
    seuil_minimum: '300',
    minimum_perception: '5',
    plafond: '',
    tranches: JSON.stringify(
      [
        { plafond: 30000, taux_par_100: 1 },
        { plafond: 100000, taux_par_100: 1.5 },
        { plafond: null, taux_par_100: 2 },
      ],
      null,
      2
    ),
  });

  useEffect(() => {
    fetchBackups();
    fetchBaremesTimbre();
  }, []);

  const fetchBackups = async () => {
    try {
      const res = await fetch('/api/bureau/backups');
      const json = await res.json();
      setBackups(json);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchBaremesTimbre = async () => {
    try {
      const res = await fetch('/api/bureau/parametres/baremes-droit-timbre');
      const json = await res.json();
      if (!res.ok) throw new Error(json?.detail || 'Impossible de charger les barèmes.');
      setBaremesTimbre(json);
    } catch (err) {
      setBaremeError(err instanceof Error ? err.message : 'Erreur de chargement des barèmes.');
    }
  };

  const saveBaremeTimbre = async (e: React.FormEvent) => {
    e.preventDefault();
    setBaremeError('');
    try {
      const tranches = JSON.parse(baremeForm.tranches);
      const res = await fetch('/api/bureau/parametres/baremes-droit-timbre', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date_effet: baremeForm.date_effet,
          seuil_minimum: Number(baremeForm.seuil_minimum),
          minimum_perception: Number(baremeForm.minimum_perception),
          plafond: baremeForm.plafond === '' ? null : Number(baremeForm.plafond),
          tranches,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.detail || 'Impossible d’enregistrer le barème.');
      await fetchBaremesTimbre();
      alert('Barème enregistré. Vérifiez son exactitude auprès du Code du timbre algérien avant toute facturation réelle.');
    } catch (err) {
      setBaremeError(err instanceof Error ? err.message : 'Barème invalide.');
    }
  };

  const handleCreerBackup = async () => {
    try {
      await fetch('/api/bureau/backups/creer', { method: 'POST' });
      fetchBackups();
      alert('Sauvegarde manuelle créée avec succès !');
    } catch (err: any) {
      alert(err.message);
    }
  };

  const saveBackupConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await fetch('/api/bureau/config/backup', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backupConfig)
      });
      alert('Configuration des sauvegardes enregistrée !');
    } catch (err: any) {
      alert(err.message);
    }
  };

  const saveProfil = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await fetch('/api/bureau/config/profils', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ devis: profilDevis, facture: profilDevis, ticket: profilDevis })
      });
      alert('Profil entreprise mis à jour !');
      onRefresh();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const activateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/bureau/config/license', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cle: licenseKey,
          client_nom: 'SARL CLIENT OFFICIEL ACTIF',
          date_expiration: '2028-12-31'
        })
      });
      if (res.ok) {
        alert('Licence activée avec succès !');
        onRefresh();
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in max-w-5xl mx-auto">
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <h2 className="text-2xl font-black text-slate-900">{translateStatic("Paramètres, Sauvegardes & Licence")}</h2>
        <p className="text-sm text-slate-500 mt-1">{translateStatic("Configuration générale de l'ERP, profils d'impression et gestion des clés de licence.")}</p>
      </div>

      {/* Licence Card */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
          <Shield className="w-5 h-5 text-indigo-600" /> {" "}{translateStatic("Gestion de Licence Logiciel (Client)")}</h3>
        <form onSubmit={activateLicense} className="flex gap-4">
          <input
            type="text"
            value={licenseKey}
            onChange={e => setLicenseKey(e.target.value)}
            placeholder={translateStatic("Clé d'activation (ex: GSKEY-...)")}
            className="flex-1 p-2.5 border border-slate-200 rounded-xl font-mono text-sm"
            required
          />
          <button
            type="submit"
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm shadow-md"
          >
            {translateStatic("Activer la Licence")}</button>
        </form>
        <div className="text-xs text-slate-500">
          {translateStatic("Statut:")}{" "}<strong className={data.license.est_valide ? 'text-emerald-600' : 'text-red-600'}>
            {data.license.est_valide ? `Valide (${data.license.jours_restants} jours restants)` : 'Expirée ou Invalide'}
          </strong>
        </div>
      </div>

      {/* Company Profile Edit */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h3 className="font-bold text-lg text-slate-800">{translateStatic("Profil Entreprise (Entête Devis, Factures & Tickets)")}</h3>
        <form onSubmit={saveProfil} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">{translateStatic("Raison Sociale / Entête")}</label>
              <input
                type="text"
                value={profilDevis.entete_nom}
                onChange={e => setProfilDevis({ ...profilDevis, entete_nom: e.target.value })}
                className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">{translateStatic("Slogan")}</label>
              <input
                type="text"
                value={profilDevis.slogan}
                onChange={e => setProfilDevis({ ...profilDevis, slogan: e.target.value })}
                className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">{translateStatic("RC (Registre Commerce)")}</label>
              <input
                type="text"
                value={profilDevis.rc}
                onChange={e => setProfilDevis({ ...profilDevis, rc: e.target.value })}
                className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">{translateStatic("NIF")}</label>
              <input
                type="text"
                value={profilDevis.nif}
                onChange={e => setProfilDevis({ ...profilDevis, nif: e.target.value })}
                className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">{translateStatic("Téléphone")}</label>
              <input
                type="text"
                value={profilDevis.telephone}
                onChange={e => setProfilDevis({ ...profilDevis, telephone: e.target.value })}
                className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">{translateStatic("Adresse")}</label>
            <input
              type="text"
              value={profilDevis.adresse}
              onChange={e => setProfilDevis({ ...profilDevis, adresse: e.target.value })}
              className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm shadow-md"
            >
              {translateStatic("Enregistrer le Profil")}</button>
          </div>
        </form>
      </div>

      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h3 className="font-bold text-lg text-slate-800">{translateStatic("Barèmes du droit de timbre (règlements en espèces)")}</h3>
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
          Les taux initiaux sont des valeurs configurables et doivent être confirmés selon le Code du timbre algérien en vigueur avant usage fiscal.
        </p>
        {baremeError && <div role="alert" className="text-sm text-red-700">{baremeError}</div>}
        <form onSubmit={saveBaremeTimbre} className="grid grid-cols-2 gap-3">
          <label className="text-xs font-bold text-slate-600">
            Date d’effet
            <input type="date" className="w-full p-2.5 border border-slate-200 rounded-xl text-sm" required
              value={baremeForm.date_effet}
              onChange={(e) => setBaremeForm({ ...baremeForm, date_effet: e.target.value })} />
          </label>
          <label className="text-xs font-bold text-slate-600">
            Seuil minimum (DA)
            <input type="number" min="0" step="0.01" className="w-full p-2.5 border border-slate-200 rounded-xl text-sm" required
              value={baremeForm.seuil_minimum}
              onChange={(e) => setBaremeForm({ ...baremeForm, seuil_minimum: e.target.value })} />
          </label>
          <label className="text-xs font-bold text-slate-600">
            Minimum de perception (DA)
            <input type="number" min="0" step="0.01" className="w-full p-2.5 border border-slate-200 rounded-xl text-sm" required
              value={baremeForm.minimum_perception}
              onChange={(e) => setBaremeForm({ ...baremeForm, minimum_perception: e.target.value })} />
          </label>
          <label className="text-xs font-bold text-slate-600">
            Plafond global (DA, facultatif)
            <input type="number" min="0" step="0.01" className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
              value={baremeForm.plafond}
              onChange={(e) => setBaremeForm({ ...baremeForm, plafond: e.target.value })} />
          </label>
          <label className="col-span-2 text-xs font-bold text-slate-600">
            Tranches JSON — plafond et taux par 100 DA (la dernière tranche doit avoir plafond: null)
            <textarea className="w-full p-2.5 border border-slate-200 rounded-xl text-sm font-mono" rows={6} required
              value={baremeForm.tranches}
              onChange={(e) => setBaremeForm({ ...baremeForm, tranches: e.target.value })} />
          </label>
          <div className="col-span-2 flex justify-end">
            <button type="submit" className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm">
              Enregistrer / confirmer le barème versionné
            </button>
          </div>
        </form>
        <div className="space-y-2 text-sm">
          {baremesTimbre.map((bareme) => (
            <div key={bareme.id} className="border border-slate-200 rounded-xl p-3">
              <strong>Applicable à partir du {bareme.date_effet}</strong>
              <span> · Seuil {bareme.seuil_minimum} DA · Minimum {bareme.minimum_perception} DA</span>
              <div className="text-xs text-slate-500">{bareme.tranches.map((tranche: any) =>
                `${tranche.plafond === null ? 'au-delà' : `jusqu’à ${tranche.plafond} DA`} : ${tranche.taux_par_100} DA / 100 DA`
              ).join(' · ')}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Sauvegardes */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
            <Database className="w-5 h-5 text-indigo-600" /> {" "}{translateStatic("Sauvegardes & Rétention Automatique")}</h3>
          <button
            onClick={handleCreerBackup}
            className="flex items-center space-x-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm shadow-md"
          >
            <Download className="w-4 h-4" />
            <span>{translateStatic("Créer Sauvegarde Manuelle")}</span>
          </button>
        </div>

        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 font-bold text-slate-600">
              <tr>
                <th className="p-3">{translateStatic("Nom du Fichier")}</th>
                <th className="p-3">{translateStatic("Date")}</th>
                <th className="p-3">{translateStatic("Taille")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.map(b => (
                <tr key={b.name} className="hover:bg-slate-50">
                  <td className="p-3 font-mono font-bold text-slate-800">{b.name}</td>
                  <td className="p-3 text-slate-600">{new Date(b.time).toLocaleString('fr-FR')}</td>
                  <td className="p-3 text-slate-600">{(b.size / 1024).toFixed(1)} {" "}{translateStatic("Ko")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
