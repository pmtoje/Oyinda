import { afterEach, describe, expect, it, vi } from 'vitest';
import { PericulumStaging, SeedFiStaging } from '../src/integrations/provider-staging.js';

afterEach(() => { vi.unstubAllGlobals(); });

describe('staging provider transports', () => {
  const cfg = {
    apiBaseUrl: 'https://sandbox.vendor.example/',
    tokenUrl: 'https://login.vendor.example/oauth/token',
    clientId: 'synthetic-test-client',
    clientSecret: 'synthetic-test-secret',
  };

  it('requires HTTPS and rejects embedded credentials', () => {
    expect(() => new PericulumStaging({ ...cfg, apiBaseUrl: 'http://sandbox.vendor.example' })).toThrow(/HTTPS/);
    expect(() => new SeedFiStaging('https://user:pass@vendor.example')).toThrow(/HTTPS/);
  });

  it('sends published Periculum transaction analytics payload with OAuth token', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/oauth/token')) return new Response(JSON.stringify({ access_token: 'test-token', expires_in: 600 }), { status: 200 });
      return new Response(JSON.stringify({ data: { total_credit_turnover: 5000 } }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetcher);
    const adapter = new PericulumStaging(cfg);
    const entry = { transactionDate: '2026-01-01T00:00:00.000Z', details: 'synthetic transaction', amount: 5000, type: 'credit' as const };
    expect(await adapter.analyseBusinessTransactions({ customerId: 'synthetic-customer', transactions: [entry] })).toEqual({ data: { total_credit_turnover: 5000 } });
    expect(calls[0]!.url).toBe(cfg.tokenUrl);
    expect(String(calls[0]!.init.body)).toContain('grant_type=client_credentials');
    expect(calls[1]!.url).toBe(cfg.apiBaseUrl + 'statements/transaction-analytics');
    expect((calls[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer test-token');
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ output: { customerId: 'synthetic-customer', customerType: 'BUSINESS', transactions: [entry] } });
    await adapter.analyseBusinessTransactions({ customerId: 'synthetic-customer', transactions: [entry] });
    expect(calls.filter((x) => x.url.includes('/oauth/token'))).toHaveLength(1);
  });

  it('fails closed when the Periculum token is rejected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(new PericulumStaging(cfg).analyseBusinessTransactions({ customerId: 'demo', transactions: [
      { transactionDate: '2026-01-01', details: 'demo', amount: 100, type: 'debit' },
    ] })).rejects.toThrow(/token request rejected/);
  });

  it('does not invent a SeedFi credit-check endpoint', async () => {
    await expect(new SeedFiStaging('https://seedfi-sandbox.example').creditReport()).rejects.toThrow(/not provisioned/);
  });
});
