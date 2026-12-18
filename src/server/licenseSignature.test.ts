import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { verifyLicenseSignature } from './license.ts';

test('license signatures verify with the generated Ed25519 public key', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const payload = {
    iss: 'license-service' as const,
    sub: crypto.randomUUID(),
    inst: crypto.randomUUID(),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    features: ['sales'],
    maxInstallations: 1,
    status: 'active' as const,
  };
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = `${header}.${body}`;
  const signature = crypto.sign(null, Buffer.from(input), privateKey).toString('base64url');
  const publicKeyPem = publicKey.export({ format: 'pem', type: 'spki' }).toString();

  assert.deepEqual(verifyLicenseSignature(`${input}.${signature}`, publicKeyPem), payload);
  const invalidSignature = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
  assert.equal(verifyLicenseSignature(`${input}.${invalidSignature}`, publicKeyPem), null);
});
