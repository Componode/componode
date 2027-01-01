import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { COMPOSE_PROJECT, PLAYWRIGHT_DIR, isWorkloadComposeProject } from './env.js';

const execFileP = promisify(execFile);

export function resolveComposeProject(env: NodeJS.ProcessEnv = {}): string {
  return env.PW_COMPOSE_PROJECT ?? process.env.PW_COMPOSE_PROJECT ?? COMPOSE_PROJECT;
}

export function composeArgs(extra: string[] = [], project = resolveComposeProject()): string[] {
  if (!isWorkloadComposeProject(project)) {
    throw new Error(`unsafe compose project for workload orchestration: ${project}`);
  }
  return [
    'compose',
    '-f', `${PLAYWRIGHT_DIR}/compose.test.yml`,
    '--project-name', project,
    '--project-directory', PLAYWRIGHT_DIR,
    ...extra,
  ];
}

/** Fail-closed guard — this helper may only ever target the workload project or one of its lanes. */
export function guardComposeArgv(argv: string[]): void {
  const projectIndex = argv.indexOf('--project-name');
  const project = projectIndex >= 0 ? argv[projectIndex + 1] : undefined;
  if (!project) {
    throw new Error(`compose invocation missing --project-name for a ${COMPOSE_PROJECT} workload project`);
  }
  if (!isWorkloadComposeProject(project)) {
    throw new Error(`compose invocation uses unsafe workload project: ${project}`);
  }
  const joined = argv.join(' ');
  if (/\b(system|builder|image|container|volume|network)\s+prune\b|\bprune\b/.test(joined)) {
    throw new Error('docker prune operations are forbidden in the workload orchestrator');
  }
}

export function compose(argv: string[], env: NodeJS.ProcessEnv = {}): string {
  const args = composeArgs(argv, resolveComposeProject(env));
  guardComposeArgv(args);
  return execFileSync('docker', args, {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString();
}

export async function composeAsync(argv: string[], env: NodeJS.ProcessEnv = {}) {
  const args = composeArgs(argv, resolveComposeProject(env));
  guardComposeArgv(args);
  return execFileP('docker', args, {
    env: { ...process.env, ...env },
    maxBuffer: 32 * 1024 * 1024,
  });
}

export function composeBuild(env: NodeJS.ProcessEnv): void {
  compose(['build', '--quiet'], env);
}

export function composeUp(env: NodeJS.ProcessEnv, services: string[] = []): void {
  compose(['up', '-d', '--wait', ...services], env);
}

export function composeDown(env: NodeJS.ProcessEnv = {}): void {
  try {
    compose(['down', '-v', '--remove-orphans', '--timeout', '0'], env);
  } catch {
    // down is best-effort during failure cleanup.
  }
}

export async function waitHealthy(service: string, env: NodeJS.ProcessEnv, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const out = compose(['ps', '--format', '{{.Service}} {{.Health}}'], env);
      const line = out.split('\n').find((l) => l.trim().startsWith(`${service} `));
      if (line && /healthy/.test(line)) return;
      if (line && /unhealthy/.test(line)) throw new Error(`service ${service} is unhealthy`);
    } catch (err) {
      if ((err as Error).message.includes('unhealthy')) throw err;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for ${service} to become healthy`);
}

export async function waitHttp(url: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr}`);
}
