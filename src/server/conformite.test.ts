import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { InMemoryStore, store } from './store.ts';
import { verifyPassword } from './security.ts';
import {
  creerContexteTest,
  nettoyerContexte,
  reqBearer,
  type TestContext,
} from './routes/test-setup.ts';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await creerContexteTest();
});

afterEach(() => {
  ctx.server.close();
  nettoyerContexte(ctx);
});

async function creerBonVente() {
  const result = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
    date_bon: '2026-03-10',
    client_id: ctx.clientTestId,
    montant_verse: 10000,
    mode_reglement: 'Espèces',
    lignes: [{ produit_id: ctx.produitTestId, quantite: 1, prix_unitaire: 200 }],
  });
  assert.equal(result.status, 201);
  return result.body;
}

describe('conformité fiscale et facturation', () => {
  it('refuse la modification et la suppression d’un bon lié à une facture active', async () => {
    const bon = await creerBonVente();
    const facture = await reqBearer(
      ctx.base,
      'POST',
      '/api/bureau/factures',
      ctx.users.adminToken,
      { bon_vente_id: bon.id }
    );
    assert.equal(facture.status, 201);
    assert.equal(facture.body.client_nif, '099900000000001');
    assert.equal(facture.body.emetteur_rc, '16/00-0987654B19');

    const modification = await reqBearer(
      ctx.base,
      'PUT',
      `/api/bureau/bons-vente/${bon.id}`,
      ctx.users.adminToken,
      {}
    );
    const suppression = await reqBearer(
      ctx.base,
      'DELETE',
      `/api/bureau/bons-vente/${bon.id}`,
      ctx.users.adminToken
    );
    assert.equal(modification.status, 409);
    assert.match(modification.body.detail, /avoir/i);
    assert.equal(suppression.status, 409);
    assert.match(suppression.body.detail, /avoir/i);
  });

  it('exige le NIF et le RC du client avant l’émission de la facture', async () => {
    const bon = await creerBonVente();
    const client = store.clients.find((entry) => entry.id === ctx.clientTestId)!;
    client.rc = '';
    client.nrc = '';

    const facture = await reqBearer(
      ctx.base,
      'POST',
      '/api/bureau/factures',
      ctx.users.adminToken,
      { bon_vente_id: bon.id }
    );
    assert.equal(facture.status, 400);
    assert.match(facture.body.detail, /RC client/);
  });

  it('refuse la facture si le NIF ou le RC de l’émetteur manque', async () => {
    const bon = await creerBonVente();
    const profil = store.profils_entreprise.find((entry) => entry.est_defaut === 1)!;
    profil.nif = '';
    profil.nrc = '';

    const facture = await reqBearer(
      ctx.base,
      'POST',
      '/api/bureau/factures',
      ctx.users.adminToken,
      { bon_vente_id: bon.id }
    );
    assert.equal(facture.status, 400);
    assert.match(facture.body.detail, /NIF émetteur/);
    assert.match(facture.body.detail, /RC émetteur/);
  });

  it('applique le barème aux règlements espèces et isole le timbre dans la caisse', async () => {
    const result = await reqBearer(
      ctx.base,
      'POST',
      '/api/bureau/bons-vente',
      ctx.users.adminToken,
      {
        date_bon: '2026-03-10',
        client_id: ctx.clientTestId,
        montant_verse: 10000,
        mode_reglement: 'Espèces',
        lignes: [{ produit_id: ctx.produitTestId, quantite: 50, prix_unitaire: 200 }],
      }
    );
    assert.equal(result.status, 201);
    assert.equal(result.body.droit_timbre, 100);
    const versement = store.versements_clients.find(
      (entry) => entry.reference === result.body.numero
    );
    assert.equal(versement?.droit_timbre, 100);
    const mouvement = store.mouvements_caisse.find(
      (entry) => entry.document_id === result.body.id && entry.document_type === 'bon_vente'
    );
    assert.equal(mouvement?.montant, 10100);
    assert.equal(mouvement?.droit_timbre, 100);
  });

  it('permet à un administrateur de confirmer le barème initial et le versionne', async () => {
    const result = await reqBearer(
      ctx.base,
      'POST',
      '/api/bureau/parametres/baremes-droit-timbre',
      ctx.users.adminToken,
      {
        date_effet: '2026-01-01',
        seuil_minimum: 300,
        minimum_perception: 5,
        plafond: null,
        tranches: [
          { plafond: 30000, taux_par_100: 1 },
          { plafond: 100000, taux_par_100: 1.5 },
          { plafond: null, taux_par_100: 2 },
        ],
      }
    );
    assert.equal(result.status, 200);
    assert.match(result.body.source, /configuré/);
    assert.equal(store.baremes_droit_timbre.filter((entry) => entry.date_effet === '2026-01-01').length, 1);
  });

  it('refuse le seed de démonstration en production et exige un mot de passe initial', () => {
    const envAvant = {
      nodeEnv: process.env.NODE_ENV,
      initialPassword: process.env.INITIAL_ADMIN_PASSWORD,
    };
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.INITIAL_ADMIN_PASSWORD;
      assert.throws(() => new InMemoryStore(), /INITIAL_ADMIN_PASSWORD/);

      process.env.INITIAL_ADMIN_PASSWORD = 'SecureTest#2026';
      const productionStore = new InMemoryStore();
      assert.equal(productionStore.utilisateurs.length, 1);
      assert.equal(productionStore.utilisateurs[0]?.username, 'admin');
      assert.equal(
        verifyPassword('admin123', productionStore.utilisateurs[0]!.password_hash),
        false
      );
    } finally {
      if (envAvant.nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = envAvant.nodeEnv;
      if (envAvant.initialPassword === undefined) delete process.env.INITIAL_ADMIN_PASSWORD;
      else process.env.INITIAL_ADMIN_PASSWORD = envAvant.initialPassword;
    }
  });

  it('protège les réinitialisations de production et audite avant une opération autorisée', async () => {
    const envAvant = {
      nodeEnv: process.env.NODE_ENV,
      resetFlag: process.env.FORCE_PRODUCTION_RESET,
    };
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.FORCE_PRODUCTION_RESET;
      const bloque = await reqBearer(
        ctx.base,
        'POST',
        '/api/bureau/systeme/reinitialiser',
        ctx.users.adminToken,
        { password: 'AdminTest#2026' }
      );
      assert.equal(bloque.status, 409);
      const vidageBloque = await reqBearer(
        ctx.base,
        'POST',
        '/api/bureau/systeme/vider-donnees-test',
        ctx.users.adminToken,
        { password: 'AdminTest#2026' }
      );
      assert.equal(vidageBloque.status, 409);

      process.env.FORCE_PRODUCTION_RESET = '1';
      const doubleConfirmation = await reqBearer(
        ctx.base,
        'POST',
        '/api/bureau/systeme/reinitialiser',
        ctx.users.adminToken,
        { password: 'AdminTest#2026' }
      );
      assert.equal(doubleConfirmation.status, 409);

      const autorise = await reqBearer(
        ctx.base,
        'POST',
        '/api/bureau/systeme/reinitialiser',
        ctx.users.adminToken,
        {
          password: 'AdminTest#2026',
          confirm_production_action: true,
          confirmation_text: 'JE CONFIRME LA SUPPRESSION DEFINITIVE',
        }
      );
      assert.equal(autorise.status, 200);
      assert.equal(
        store.journal_audit.some(
          (entry) => entry.action === 'AUTORISATION_REINITIALISATION_PRODUCTION' && entry.hash
        ),
        true
      );
    } finally {
      if (envAvant.nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = envAvant.nodeEnv;
      if (envAvant.resetFlag === undefined) delete process.env.FORCE_PRODUCTION_RESET;
      else process.env.FORCE_PRODUCTION_RESET = envAvant.resetFlag;
    }
  });
});
