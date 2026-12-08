import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, maybe } from '../../db/pool.js';
import { ok, parse, requireAnyPerm } from '../../http/context.js';
import { loadFacility } from '../facilities/access.js';
import { providerReadiness } from '../../integrations/provider-readiness.js';

/**
 * Staff-only, read-only integration preview. No third-party calls, no BVN/NIN sent,
 * and no writes to any lending decision, bureau result or financial assessment.
 */
export async function creditIntelligenceRoutes(app: FastifyInstance) {
  const db = getPool();

  app.get('/api/credit-intelligence/provider-status', async (req, reply) => {
    requireAnyPerm(req, ['bureau.request', 'financials.validate', 'risk.assess']);
    return ok(reply, providerReadiness().map((p) => ({
      provider: p.provider,
      configured: p.credentialPresent,
      endpointConfigured: p.endpointConfigured,
      connectionTested: false,
      status: 'NOT_CONNECTED' as const,
      syntheticStagingEnabled: p.provider === 'SeedFi' && process.env.APP_ENV === 'staging' && process.env.SEEDFI_STAGING_APPROVED === 'true' && Boolean(process.env.SEEDFI_API_KEY) && Boolean(process.env.SEEDFI_TEST_APPLICANT_JSON) && Boolean(process.env.SEEDFI_TEST_BVNS),
      blocker: p.blockers,
    })));
  });

  app.get('/api/facilities/:id/credit-intelligence', async (req, reply) => {
    requireAnyPerm(req, ['bureau.request', 'financials.validate', 'risk.assess']);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const f = await loadFacility(db, req, id);

    // SeedFi integration is intentionally unprovisioned until its API contract is verified.
    // Do not fabricate a score against an actual applicant.
    const seedfi = {
      provider: 'SeedFi',
      mode: 'UNAVAILABLE' as const,
      status: 'PENDING_PROVIDER_CONTRACT' as const,
      score: null,
      riskBand: null,
      reportReference: null,
      decisionEligible: false,
      note: 'No SeedFi assessment has been performed. Credentials alone do not establish a live integration.',
    };

    // Internal analytics from the latest EXISTING Credit360 analysis.
    // This is NOT a Periculum API response and must never be represented as one.
    const analysis = await maybe<any>(db,
      'SELECT id, created_at, statement_ids, summary, monthly, issues FROM statement_analysis WHERE facility_id=$1 ORDER BY created_at DESC LIMIT 1', [f.id]);
    const statements = analysis
      ? await db.query('SELECT count(*)::int AS n FROM bank_statement WHERE id = ANY($1::uuid[]) AND status = \'VALIDATED\'', [analysis.statement_ids])
      : null;
    const validatedCount: number = statements?.rows[0]?.n ?? 0;
    const statementCount: number = analysis?.statement_ids?.length ?? 0;
    const allValidated = !!analysis && statementCount > 0 && validatedCount === statementCount;
    const periculum = {
      provider: 'Periculum',
      mode: 'INTERNAL_ANALYSIS' as const,
      providerConnected: false,
      status: analysis ? (allValidated ? 'INTERNAL_ANALYSIS_AVAILABLE' : 'PROVISIONAL_STATEMENTS') : 'NO_INTERNAL_ANALYSIS',
      source: 'Credit360 internal statement analysis (NOT Periculum)',
      analysedAt: analysis?.created_at ?? null,
      analysisId: analysis?.id ?? null,
      summary: analysis?.summary ?? null,
      monthly: analysis?.monthly?.totals ?? [],
      issues: analysis?.issues ?? [],
      validatedStatementCount: validatedCount,
      statementCount,
      decisionEligible: false,
      note: 'For review only. Run and validate bank statements in Credit360; this does not constitute a provider report or an automatic credit decision.',
    };
    return ok(reply, {
      facilityId: f.id,
      classification: 'DEVELOPMENT_PREVIEW',
      customerDataSentExternally: false,
      providerCallsMade: false,
      eligibleForAutomatedApproval: false,
      seedfi,
      periculum,
    });
  });
}
