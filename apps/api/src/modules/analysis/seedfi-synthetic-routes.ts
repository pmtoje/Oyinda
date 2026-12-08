import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, one } from '../../db/pool.js';
import { actorOf, ok, parse, requireStaff } from '../../http/context.js';
import { loadFacility } from '../facilities/access.js';
import { audit } from '../audit/audit.js';
import { unprocessable } from '../../lib/errors.js';
import { requestSeedFiScore, seedFiRequestBody, stagingSeedFiClient, type SeedFiApplicant } from '../../integrations/credit-intelligence.js';

/**
 * Development-only SeedFi connectivity test. Only an explicitly configured
 * vendor-provided synthetic identity may be transmitted. The actual applicant
 * is never used, and the result is never an underwriting decision.
 */
export async function seedFiSyntheticRoutes(app: FastifyInstance) {
  const db = getPool();
  app.post('/api/facilities/:id/seedfi-synthetic-check', async (req, reply) => {
    requireStaff(req, 'bureau.request');
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const facility = await loadFacility(db, req, id);
    const client = stagingSeedFiClient();
    if (!client) throw unprocessable('SEEDFI_DISABLED', 'Synthetic staging checks are not enabled.');
    if (!process.env.SEEDFI_TEST_APPLICANT_JSON) throw unprocessable('SEEDFI_FIXTURE', 'A vendor-approved synthetic test identity must be configured.');
    let applicant: SeedFiApplicant;
    try {
      applicant = JSON.parse(process.env.SEEDFI_TEST_APPLICANT_JSON) as SeedFiApplicant;
      seedFiRequestBody(applicant);
    } catch {
      throw unprocessable('SEEDFI_FIXTURE', 'The configured synthetic test identity is invalid.');
    }
    if (!(process.env.SEEDFI_TEST_BVNS ?? '').split(',').map((x) => x.trim()).includes(applicant.bvn))
      throw unprocessable('SEEDFI_FIXTURE', 'The synthetic BVN is not on the provider-approved staging allowlist.');
    const actor = actorOf(req);
    let score;
    try {
      score = await requestSeedFiScore(client, applicant, { consentRecorded: false, stagingApproved: true, syntheticApproved: true });
    } catch {
      await audit(db, actor, { action: 'SEEDFI_SYNTHETIC_TEST_FAILED', entityType: 'facility_request',
        entityId: facility.id, facilityId: facility.id, customerId: facility.customer_id,
        outcome: 'FAILURE', metadata: { source: 'SEEDFI_STAGING_SYNTHETIC' } });
      throw unprocessable('SEEDFI_UNAVAILABLE', 'The SeedFi staging test failed. No credit score was recorded.');
    }
    if (!score.isDummyData) throw unprocessable('SEEDFI_NOT_SYNTHETIC',
      'The vendor response was not marked synthetic; it has not been saved or applied to the application.');
    const row = await one<any>(db, `INSERT INTO bureau_check(
      facility_id, customer_id, subject_kind, subject_name, identifier_type, identifier_masked,
      provider, mode, status, score, summary, requested_by, responded_at)
      VALUES ($1,$2,'INDIVIDUAL','SYNTHETIC TEST IDENTITY','BVN','***********',
      'SeedFi (STAGING TEST)','MOCK','COMPLETED',$3,$4,$5,now()) RETURNING id`, [
        facility.id, facility.customer_id, Math.round(score.reviewedScore),
        JSON.stringify({ synthetic: true, source: 'SEEDFI_STAGING_SYNTHETIC',
          reviewedScore: score.reviewedScore, overallScore: score.overallScore,
          hasCreditHistory: score.hasCreditHistory, validUntil: score.validUntil,
          decisionEligible: false }), actor.id,
      ]);
    await audit(db, actor, { action: 'SEEDFI_SYNTHETIC_TEST_COMPLETED', entityType: 'bureau_check',
      entityId: row.id, facilityId: facility.id, customerId: facility.customer_id,
      metadata: { source: 'SEEDFI_STAGING_SYNTHETIC', decisionEligible: false } });
    return ok(reply, { status: 'COMPLETED', id: row.id, synthetic: true,
      reviewedScore: score.reviewedScore, overallScore: score.overallScore,
      decisionEligible: false }, 201);
  });
}
