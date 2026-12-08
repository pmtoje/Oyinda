import { describe, expect, it, vi } from 'vitest';
import { PericulumInsightsClient, SeedFiSeedScoreClient } from '../src/integrations/credit-intelligence.js';

describe('credit intelligence provider adapters (offline unit tests)', () => {
  it('refuses non-HTTPS destinations', () => {
    expect(() => new SeedFiSeedScoreClient({ endpoint: 'http://example.org/score', apiKey: 'test', authHeader: 'x-api-key' })).toThrow(/HTTPS/);
    expect(() => new PericulumInsightsClient({ authUrl: 'http://example.org/token', baseUrl: 'https://example.org', clientId: 'a', clientSecret: 'b' })).toThrow(/HTTPS/);
  });
  it('does not send customer data without consent and staging approval', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const seed = new SeedFiSeedScoreClient({ endpoint: 'https://seed.example.org/test', apiKey: 'test', authHeader: 'x-api-key', transport: fetchMock });
    await expect(seed.requestSeedScore({ bvn: 'synthetic' }, { consentRecorded: false, stagingApproved: true })).rejects.toThrow(/consent/);
    const periculum = new PericulumInsightsClient({ authUrl: 'https://auth.example.org/token', baseUrl: 'https://api.example.org', clientId: 'id', clientSecret: 'secret', transport: fetchMock });
    await expect(periculum.businessTransactionAnalytics({ transactions: [] }, { consentRecorded: true, stagingApproved: false })).rejects.toThrow(/consent/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('handles Periculum OAuth token exchange then analytics request', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'synthetic-token', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ average_monthly_credits: 42 }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const client = new PericulumInsightsClient({ authUrl: 'https://auth.example.org/token', baseUrl: 'https://api.example.org', clientId: 'id', clientSecret: 'secret', transport: fetchMock });
    expect(await client.businessTransactionAnalytics({ output: { transactions: [] } }, { consentRecorded: true, stagingApproved: true })).toEqual({ average_monthly_credits: 42 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/statements/transaction-analytics');
  });
  it('reports provider failures without returning response bodies or credentials', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('secret provider diagnostic', { status: 403 }));
    const seed = new SeedFiSeedScoreClient({ endpoint: 'https://seed.example.org/score', apiKey: 'do-not-log-me', authHeader: 'x-api-key', transport: fetchMock });
    const result = await seed.requestSeedScore({ synthetic: true }, { consentRecorded: true, stagingApproved: true }).catch((e: Error) => e.message);
    expect(result).toContain('HTTP 403');
    expect(result).not.toContain('do-not-log-me');
    expect(result).not.toContain('secret provider diagnostic');
  });
});
