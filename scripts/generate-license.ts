import dotenv from 'dotenv';

dotenv.config();

interface Options {
  customer: string;
  expires: string;
  maxInstallations: number;
  features?: string[];
}

function parseOptions(args: string[]): Options | null {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (!name.startsWith('--') || index + 1 >= args.length || args[index + 1].startsWith('--')) {
      return null;
    }
    values.set(name.slice(2), args[++index]);
  }

  const customer = values.get('customer')?.trim() || '';
  const expires = values.get('expires') || '';
  const maxInstallations = Number(values.get('max-installations') || 1);
  const featuresValue = values.get('features');
  if (
    !customer ||
    !expires ||
    !Number.isSafeInteger(maxInstallations) ||
    maxInstallations < 1 ||
    maxInstallations > 1000 ||
    Array.from(values.keys()).some((key) => !['customer', 'expires', 'max-installations', 'features'].includes(key))
  ) {
    return null;
  }

  return {
    customer,
    expires,
    maxInstallations,
    ...(featuresValue ? { features: featuresValue.split(',').map((feature) => feature.trim()).filter(Boolean) } : {}),
  };
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const serviceUrl = (process.env.LICENSE_SERVICE_URL || '').trim().replace(/\/+$/, '');
  const adminToken = (process.env.LICENSE_ADMIN_TOKEN || '').trim();
  if (!options || !serviceUrl || !adminToken) {
    console.error(
      'Usage: npm run license:issue -- --customer "Client" --expires YYYY-MM-DD [--max-installations 1] [--features sales,inventory]\n' +
      'Set LICENSE_SERVICE_URL and LICENSE_ADMIN_TOKEN before running.'
    );
    process.exitCode = 1;
    return;
  }

  const response = await fetch(`${serviceUrl}/api/licenses/admin/issue`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      customerName: options.customer,
      expiresAt: options.expires,
      maxInstallations: options.maxInstallations,
      ...(options.features ? { features: options.features } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  let result: unknown;
  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`License service returned invalid JSON (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const detail =
      typeof result === 'object' && result !== null && 'detail' in result && typeof result.detail === 'string'
        ? result.detail
        : `HTTP ${response.status}`;
    throw new Error(`License issuance failed: ${detail}`);
  }

  if (
    typeof result !== 'object' ||
    result === null ||
    !('key' in result) ||
    typeof result.key !== 'string' ||
    !('licenseId' in result) ||
    typeof result.licenseId !== 'string'
  ) {
    throw new Error('License service returned an invalid issuance response.');
  }

  console.log(`Client: ${options.customer}`);
  console.log(`License ID: ${result.licenseId}`);
  console.log(`Activation key (shown once): ${result.key}`);
  console.log(`Expires: ${options.expires}`);
  console.log('Deliver the activation key securely to the client.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'License issuance failed.');
  process.exitCode = 1;
});
