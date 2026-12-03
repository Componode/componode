import { test, expect } from '@playwright/test';
import {
  assertComposeProject,
  assertEnvSafe,
  PreflightError,
} from '../../scripts/preflight.js';
import { loadWorkloadEnv } from '../../scripts/env.js';

const PW_ENV_KEYS = [
  'PW_COMPOSE_PROJECT',
  'PW_LANE_INDEX',
  'PW_APP_PORT',
  'PW_HTTP_PORT',
  'PW_HTTPS_PORT',
  'PW_PG_PORT',
] as const;

function withPwEnv<T>(values: Record<string, string | undefined>, fn: () => T): T {
  const originals = new Map<string, string | undefined>();
  for (const key of PW_ENV_KEYS) {
    originals.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const key of PW_ENV_KEYS) {
      const original = originals.get(key);
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    }
  }
}

test.describe('preflight fail-closed rules', () => {
  test('accepts only the base workload project or safe workload lane projects', () => {
    for (const bad of [
      'componode',
      'default',
      'pw',
      'componode-pw_',
      'componode-pw-',
      'componode-pw--desktop',
      'componode-pw-desktop-',
      'componode-pw-Desktop',
      'componode-pw-desktop$1',
      'componode-pw/desktop',
      '',
    ]) {
      expect(() => assertComposeProject(bad)).toThrow(PreflightError);
    }
    for (const good of ['componode-pw', 'componode-pw-desktop-1', 'componode-pw-smoke']) {
      expect(() => assertComposeProject(good)).not.toThrow();
    }
  });

  test('rejects host ports that collide with the normal stack', () => {
    const base = loadWorkloadEnv();
    for (const field of ['appHostPort', 'httpHostPort', 'httpsHostPort', 'pgHostPort'] as const) {
      for (const badPort of [3000, 5432, 80, 443]) {
        const env = { ...base, [field]: badPort };
        expect(() => assertEnvSafe(env)).toThrow(PreflightError);
      }
    }
  });

  test('rejects duplicate test ports', () => {
    const base = loadWorkloadEnv();
    const env = { ...base, appHostPort: 8080, httpHostPort: 8080 };
    expect(() => assertEnvSafe(env)).toThrow(PreflightError);
  });

  test('rejects non-https and non-.test base URLs', () => {
    const base = loadWorkloadEnv();
    for (const bad of [
      'http://app.componode-pw.test',
      'https://localhost',
      'https://192.168.1.5',
      'https://app.example.com',
    ]) {
      expect(() => assertEnvSafe({ ...base, baseURL: bad })).toThrow(PreflightError);
    }
  });

  test('accepts the default workload environment', () => {
    expect(() => assertEnvSafe(loadWorkloadEnv())).not.toThrow();
  });

  test('derives deterministic lane ports from PW_LANE_INDEX', () => {
    withPwEnv({ PW_LANE_INDEX: '2' }, () => {
      const env = loadWorkloadEnv('definitely-missing.env');
      expect(env.laneIndex).toBe(2);
      expect(env.appHostPort).toBe(3320);
      expect(env.httpHostPort).toBe(8100);
      expect(env.httpsHostPort).toBe(8463);
      expect(env.pgHostPort).toBe(5564);
      expect(() => assertEnvSafe(env)).not.toThrow();
    });
  });

  test('explicit lane port overrides beat derived defaults', () => {
    withPwEnv({ PW_LANE_INDEX: '2', PW_HTTP_PORT: '18181' }, () => {
      const env = loadWorkloadEnv('definitely-missing.env');
      expect(env.httpHostPort).toBe(18181);
      expect(env.httpsHostPort).toBe(8463);
      expect(() => assertEnvSafe(env)).not.toThrow();
    });
  });
});
