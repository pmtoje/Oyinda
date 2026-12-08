import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

/** Only synthetic environment values; never connects to a real database. */
const base = {
  NODE_ENV: 'production',
  APP_ENV: 'staging',
  SEED_DEMO_DATA: 'true',
  DEMO_ISOLATION_REQUIRED: 'true',
  DEMO_DATABASE_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
  DATABASE_URL: 'postgresql://postgres.aaaaaaaaaaaaaaaaaaaa:test@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
  SUPABASE_URL: 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',
  HMAC_KEY: Buffer.alloc(32, 1).toString('base64'),
  DATA_KEY: Buffer.alloc(32, 2).toString('base64'),
  WEB_ORIGIN: 'https://credit360-demo.example.com',
};

describe('demo environment cannot connect to production or an unknown database', () => {
  it('allows only a matching isolated Supabase pooler or direct host', () => {
    expect(loadEnv(base).APP_ENV).toBe('staging');
    expect(loadEnv({ ...base, DATABASE_URL:
      'postgresql://postgres:test@db.aaaaaaaaaaaaaaaaaaaa.supabase.co:5432/postgres' }).APP_ENV).toBe('staging');
  });
  it('rejects the existing Credit360 production project', () => {
    expect(() => loadEnv({ ...base, DEMO_DATABASE_PROJECT_REF: 'buhofufmmhzpkpajxvwr',
      DATABASE_URL: 'postgresql://postgres.buhofufmmhzpkpajxvwr:test@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
      SUPABASE_URL: 'https://buhofufmmhzpkpajxvwr.supabase.co' })).toThrow(/production database/);
  });
  it('rejects mismatched database hosts, storage URLs and production mode', () => {
    expect(() => loadEnv({ ...base, DATABASE_URL:
      'postgresql://postgres.bbbbbbbbbbbbbbbbbbbb:test@aws-0-eu-west-1.pooler.supabase.com:6543/postgres' })).toThrow(/not connected to the expected/);
    expect(() => loadEnv({ ...base, SUPABASE_URL: 'https://bbbbbbbbbbbbbbbbbbbb.supabase.co' })).toThrow(/does not match/);
    expect(() => loadEnv({ ...base, APP_ENV: 'production' })).toThrow(/APP_ENV=staging/);
    expect(() => loadEnv({ ...base, DEMO_DATABASE_PROJECT_REF: '' })).toThrow(/DEMO_DATABASE_PROJECT_REF/);
  });
});
