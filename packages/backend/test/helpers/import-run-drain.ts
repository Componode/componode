// Spec 114 / issue #410: shared guarded drain for the two test funnels
// (truncation and database teardown). Import workers keep writing
// post-completion artifacts after the terminal status write, so no
// database-destroying action may run while a worker is alive.
//
// The try/catch import is the worker-existence test: workers can only exist
// if this module evaluated successfully in the process, in which case the
// import resolves from the module cache and the drain runs — regardless of
// how DATABASE_URL was manipulated since. If the import throws (the service
// module evaluates db/connection at module scope, which requires
// DATABASE_URL), the module never loaded and no worker can exist.
//
// Known limitation: vi.resetModules() orphans the original service instance
// — its queue becomes unreachable and a re-import produces a fresh instance
// with an empty queue. The funnel contract therefore carries one discipline:
// a test must never reset modules while import workers are in flight. No
// current suite does (resets happen before runs start or after teardown),
// and closing the hole would require production-side registry machinery
// disproportionate to this bugfix.
export async function drainImportRunQueueIfAvailable(): Promise<void> {
  let drainImportRunQueue: () => Promise<void>;
  try {
    ({ drainImportRunQueue } = await import("../../src/services/import-run-service.js"));
  } catch {
    // Module never evaluated — see header comment; no workers can exist.
    return;
  }
  // Outside the try: a failing drain is a real problem and must surface.
  await drainImportRunQueue();
}
