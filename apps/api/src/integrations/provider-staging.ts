import { IntegrationError } from './types.js';

/**
 * Integration transports used ONLY by the explicit, non-production staging workflow.
 * Hosts are provided by the vendor and vetted by the bank. Never log credentials or request bodies.
 */
export type ProviderName = 'SeedFi' | 'Periculum';
export type StagingConfig = {
  apiBaseUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
};

function httpsUrl(url: string): URL {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    throw new Error('Provider endpoints must be plain HTTPS URLs without embedded credentials or fragments');
  }
  return parsed;
}

async function fetchWithin(url: string, init: RequestInit, provider: ProviderName, timeoutMs = 12_000): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  } catch {
    throw new IntegrationError(provider, 'Staging provider unreachable or timed out');
  }
}

/** OAuth 2.0 client_credentials transport for Periculum Insights. */
export class PericulumStaging {
  private bearer: { token: string; expiresAt: number } | null = null;
  private readonly base: URL;
  private readonly tokenUrl: URL;

  constructor(private readonly config: StagingConfig) {
    this.base = httpsUrl(config.apiBaseUrl);
    this.tokenUrl = httpsUrl(config.tokenUrl);
    if (!config.clientId || !config.clientSecret) throw new Error('Periculum staging credentials are required');
  }

  private async accessToken(): Promise<string> {
    if (this.bearer && this.bearer.expiresAt > Date.now() + 60_000) return this.bearer.token;
    const form = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
    });
    const response = await fetchWithin(this.tokenUrl.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form,
    }, 'Periculum');
    if (!response.ok) throw new IntegrationError('Periculum', 'Staging OAuth token request rejected', response.status >= 500);
    const result: unknown = await response.json().catch(() => null);
    if (!result || typeof result !== 'object') throw new IntegrationError('Periculum', 'Invalid OAuth response');
    const token = (result as Record<string, unknown>).access_token;
    const expires = (result as Record<string, unknown>).expires_in;
    if (typeof token !== 'string' || !token) throw new IntegrationError('Periculum', 'OAuth response missing access token');
    this.bearer = { token, expiresAt: Date.now() + (typeof expires === 'number' && expires > 0 ? expires : 300) * 1000 };
    return token;
  }

  /**
   * Periculum's published POST /statements/transaction-analytics contract.
   * Amounts are major currency units, NOT integer kobo.
   */
  async analyseBusinessTransactions(input: {
    customerId: string;
    transactions: Array<{ transactionDate: string; details: string; amount: number; type: 'credit' | 'debit' }>;
  }): Promise<unknown> {
    if (!input.transactions.length || input.transactions.length > 2000) {
      throw new IntegrationError('Periculum', 'Staging transaction batch must contain 1 to 2000 entries', false);
    }
    const endpoint = new URL('statements/transaction-analytics', this.base.toString().replace(/\/?$/, '/'));
    const response = await fetchWithin(endpoint.toString(), {
      method: 'POST',
      headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ output: { customerId: input.customerId, customerType: 'BUSINESS', transactions: input.transactions } }),
    }, 'Periculum', 20_000);
    if (!response.ok) throw new IntegrationError('Periculum', 'Staging analytics request rejected', response.status >= 500);
    return response.json().catch(() => { throw new IntegrationError('Periculum', 'Invalid staging analytics response'); });
  }
}

/**
 * SeedFi has an advertised API-first loan engine, but the customer's staging
 * API contract (endpoints, auth scheme and response schema) has not yet been supplied.
 * Deliberately do not guess a credit-check URL or interpret a score as a bureau report.
 */
export class SeedFiStaging {
  constructor(readonly baseUrl: string) { httpsUrl(baseUrl); }
  async creditReport(): Promise<never> {
    throw new IntegrationError('SeedFi', 'Staging credit-report contract not provisioned', false);
  }
}
