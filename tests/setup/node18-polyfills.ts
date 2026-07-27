/**
 * Node 18 compatibility polyfills for Jest.
 *
 * cheerio@1.0.0 (stable) pulls in undici, which references the `File` Web API
 * global at module evaluation time.  `File` became a Node.js global in v20.0.0;
 * on Node 18 it lives in the `buffer` module but is not automatically exposed.
 *
 * `setupFiles` runs in the Jest worker context before any test-suite modules
 * are required, so setting the global here ensures it is present when
 * undici/cheerio initialise.
 *
 * This polyfill is a no-op on Node 20+ because the `typeof` guard short-circuits.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
if (typeof (globalThis as any).File === 'undefined') {
  // `buffer.File` exists on Node 18.13+ (backported from v20).
  // On older 18.x it will also be undefined, so we guard again.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const bufferFile = require('buffer').File;
  if (bufferFile !== undefined) {
    (globalThis as any).File = bufferFile;
  }
}
