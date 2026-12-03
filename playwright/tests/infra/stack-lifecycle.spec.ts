import { test, expect } from '@playwright/test';
import { guardComposeArgv, composeArgs } from '../../scripts/compose.js';
import { COMPOSE_PROJECT } from '../../scripts/env.js';

test.describe('compose orchestration safety', () => {
  test('every compose invocation is scoped to the active workload project', () => {
    const argv = composeArgs(['down', '-v']);
    expect(argv.join(' ')).toContain(`--project-name ${COMPOSE_PROJECT}`);
    expect(() => guardComposeArgv(argv)).not.toThrow();
  });

  test('lane compose invocations preserve their lane workload project', () => {
    const argv = composeArgs(['down', '-v'], 'componode-pw-desktop-2');
    expect(argv.join(' ')).toContain('--project-name componode-pw-desktop-2');
    expect(() => guardComposeArgv(argv)).not.toThrow();
  });

  test('prune operations are refused', () => {
    expect(() => guardComposeArgv(['compose', '--project-name', COMPOSE_PROJECT, 'system', 'prune'])).toThrow(/forbidden/i);
    expect(() => guardComposeArgv(['compose', '--project-name', 'componode-pw-smoke', 'system', 'prune'])).toThrow(/forbidden/i);
  });

  test('unscoped or non-workload invocations are refused', () => {
    expect(() => guardComposeArgv(['compose', 'down'])).toThrow(/project-name/);
    expect(() => guardComposeArgv(['compose', '--project-name', 'componode', 'down'])).toThrow();
    expect(() => guardComposeArgv(['compose', '--project-name', 'default', 'down'])).toThrow();
  });
});
