import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enregistrerRequete, normaliserRoute, rendreMetriques } from './observability.ts';

describe('observabilité', () => {
  it('réduit la cardinalité des routes', () => {
    assert.equal(normaliserRoute('/api/bureau/ventes/123?x=1'), '/api/bureau/ventes/:id');
    assert.equal(normaliserRoute('/api/clients/45/factures/9'), '/api/clients/:id/factures/:id');
    assert.equal(
      normaliserRoute('/api/x/3f2504e0-4f89-11d3-9a0c-0305e82c3301'),
      '/api/x/:uuid'
    );
  });

  it('expose des métriques au format Prometheus', () => {
    enregistrerRequete('GET', '/api/test', 200, 0.03);
    enregistrerRequete('GET', '/api/test', 500, 3);
    const t = rendreMetriques();
    assert.match(t, /app_http_requests_total\{method="GET",route="\/api\/test",status="200"\} 1/);
    assert.match(t, /app_http_requests_total\{method="GET",route="\/api\/test",status="500"\} 1/);
    assert.match(t, /app_http_request_duration_seconds_count\{method="GET",route="\/api\/test"\} 2/);
    assert.match(t, /app_uptime_seconds/);
  });
});
