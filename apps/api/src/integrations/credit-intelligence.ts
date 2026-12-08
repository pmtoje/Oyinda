import { z } from 'zod';
import { IntegrationError } from './types.js';

/**
 * Server-only transports for staged SeedFi/Periculum integration.
 * No routes call these clients yet: tenant contracts, consent and response mapping must first be verified.
 * NEVER pass API keys, tokens, raw BVNs or transaction bodies to logs.
 */
const httpsEndpoint = (value: string): URL => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.hash)
    throw new Error('Provider endpoint must be an HTTPS URL without embedded credentials');
  return url;
};
type Transport = typeof fetch;
const httpJson = async (name: string, url: URL, init: RequestInit, transport: Transport, timeoutMs = 12000): Promise<unknown> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await transport(url, { ...init, signal: controller.signal, redirect: 'error', cache: 'no-store' });
    if (!response.ok) throw new IntegrationError(name, `Provider request failed (HTTP ${response.status})`, response.status === 429 || response.status >= 500);
    const data: unknown = await response.json();
    // Reject unexpected top-level responses rather than blindly trusting a third party.
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new IntegrationError(name, 'Unexpected JSON response format', false);
    return data;
  } catch (error) {
    if (error instanceof IntegrationError) throw error;
    throw new IntegrationError(name, error instanceof Error && error.name === 'AbortError' ? 'Request timed out' : 'Provider request could not be completed');
  } finally {
    clearTimeout(timeout);
  }
};

const TokenResponse = z.object({ access_token: z.string().min(5), token_type: z.string().optional(), expires_in: z.coerce.number().positive().optional() }).passthrough();

/**
 * Periculum Insights uses OAuth 2 client_credentials. Caller must supply the
 * vendor-confirmed token URL and staging base URL; no guessed route is used.
 */
export class PericulumInsightsClient {
  private token: { value: string; expiresAt: number } | null = null;
  private authUrl: URL;
  private baseUrl: URL;
  constructor(private options: { authUrl: string; baseUrl: string; clientId: string; clientSecret: string; transport?: Transport }) {
    this.authUrl = httpsEndpoint(options.authUrl);
    this.baseUrl = httpsEndpoint(options.baseUrl);
    if (!options.clientId || !options.clientSecret) throw new Error('Periculum Insights OAuth client credentials required');
  }
  private async accessToken() {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const raw = await httpJson('Periculum', this.authUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.options.clientId, client_secret: this.options.clientSecret }).toString(),
    }, this.options.transport ?? fetch);
    const parsed = TokenResponse.safeParse(raw);
    if (!parsed.success) throw new IntegrationError('Periculum', 'OAuth response did not contain a valid access token', false);
    this.token = { value: parsed.data.access_token, expiresAt: Date.now() + Math.max(0, (parsed.data.expires_in ?? 300) - 60) * 1000 };
    return this.token.value;
  }
  /** The published Insights API documents POST /statements/transaction-analytics. */
  async businessTransactionAnalytics(payload: unknown, permission: { consentRecorded: boolean; stagingApproved: boolean }) {
    if (!permission.consentRecorded || !permission.stagingApproved) throw new IntegrationError('Periculum', 'Explicit customer consent and staging approval required', false);
    const bearer = await this.accessToken();
    const url = new URL('/statements/transaction-analytics', this.baseUrl);
    // Prevent redirects or unexpected path substitution from forwarding credentials.
    if (url.origin !== this.baseUrl.origin) throw new Error('Invalid Periculum endpoint');
    return httpJson('Periculum', url, {
      method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    }, this.options.transport ?? fetch);
  }
}

/** SeedFi route and auth scheme are deliberately required inputs, not assumptions. */
export class SeedFiSeedScoreClient {
  private url: URL;
  constructor(private options: { endpoint: string; apiKey: string; authHeader: string; authPrefix?: string; transport?: Transport }) {
    this.url = httpsEndpoint(options.endpoint);
    if (!options.apiKey || !/^(authorization|x-[a-z0-9-]+|api-key)$/i.test(options.authHeader))
      throw new Error('SeedFi credential and verified auth header are required');
  }
  async requestSeedScore(payload: unknown, permission: { consentRecorded: boolean; stagingApproved: boolean }) {
    if (!permission.consentRecorded || !permission.stagingApproved) throw new IntegrationError('SeedFi', 'Explicit customer consent and staging approval required', false);
    return httpJson('SeedFi', this.url, {
      method: 'POST',
      headers: { [this.options.authHeader]: `${this.options.authPrefix ?? ''}${this.options.apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    }, this.options.transport ?? fetch);
  }
}
