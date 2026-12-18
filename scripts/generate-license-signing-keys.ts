import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const outputDirectory = path.resolve(process.argv[2] || 'license-key-material');
const privatePath = path.join(outputDirectory, 'license-private.pem');
const publicPath = path.join(outputDirectory, 'license-public.pem');

if (fs.existsSync(privatePath) || fs.existsSync(publicPath)) {
  console.error(`Refusing to overwrite existing signing keys in ${outputDirectory}`);
  process.exitCode = 1;
} else {
  try {
    fs.mkdirSync(outputDirectory, { recursive: true });
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(privatePath, privateKey.export({ format: 'pem', type: 'pkcs8' }), {
      flag: 'wx',
      mode: 0o600,
    });
    fs.writeFileSync(publicPath, publicKey.export({ format: 'pem', type: 'spki' }), {
      flag: 'wx',
      mode: 0o644,
    });
    console.log(`License signing keys created in: ${outputDirectory}`);
    console.log('Keep license-private.pem secret and back it up securely.');
    console.log('Configure the base64-encoded PEM values as LICENSE_PRIVATE_KEY_B64 and LICENSE_PUBLIC_KEY_B64.');
    console.log(`PowerShell private-key encoding: [Convert]::ToBase64String([IO.File]::ReadAllBytes('${privatePath}'))`);
    console.log(`PowerShell public-key encoding:  [Convert]::ToBase64String([IO.File]::ReadAllBytes('${publicPath}'))`);
  } catch (error) {
    console.error('Unable to create license signing keys:', error);
    process.exitCode = 1;
  }
}
