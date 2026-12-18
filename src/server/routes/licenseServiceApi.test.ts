import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import { licenseServiceRouter } from './licenseServiceApi.ts';

test('license service protects key issuance and fails closed without signing keys', async () => {
  const originalAdminToken = process.env.LICENSE_ADMIN_TOKEN;
  const originalPrivateKey = process.env.LICENSE_PRIVATE_KEY_B64;
  const originalPublicKey = process.env.LICENSE_PUBLIC_KEY_B64;
  delete process.env.LICENSE_PRIVATE_KEY_B64;
  delete process.env.LICENSE_PUBLIC_KEY_B64;
  process.env.LICENSE_ADMIN_TOKEN = 'test-issuer-token';

  const app = express();
  app.use(express.json());
  app.use('/api/licenses', licenseServiceRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const baseUrl = `http://127.0.0.1:${address.port}/api/licenses`;

    const unauthorized = await fetch(`${baseUrl}/admin/issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerName: 'Test', expiresAt: '2030-01-01' }),
    });
    assert.equal(unauthorized.status, 401);

    const missingSigningKeys = await fetch(`${baseUrl}/admin/issue`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-issuer-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ customerName: 'Test', expiresAt: '2030-01-01' }),
    });
    assert.equal(missingSigningKeys.status, 503);
    assert.deepEqual(await missingSigningKeys.json(), {
      detail: 'Clés de signature absentes ou incompatibles.',
      code: 'SIGNING_KEY_NOT_CONFIGURED',
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (originalAdminToken === undefined) delete process.env.LICENSE_ADMIN_TOKEN;
    else process.env.LICENSE_ADMIN_TOKEN = originalAdminToken;
    if (originalPrivateKey === undefined) delete process.env.LICENSE_PRIVATE_KEY_B64;
    else process.env.LICENSE_PRIVATE_KEY_B64 = originalPrivateKey;
    if (originalPublicKey === undefined) delete process.env.LICENSE_PUBLIC_KEY_B64;
    else process.env.LICENSE_PUBLIC_KEY_B64 = originalPublicKey;
  }
});
