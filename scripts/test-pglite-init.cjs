// Diagnostic : init PGlite + health check isolé
const path = require('path');
const ROOT = path.join(__dirname, '..');
require('esbuild').buildSync({
  entryPoints: [path.join(ROOT, 'src/server/database/prisma.client.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  external: ['@electric-sql/pglite', '@electric-sql/pglite/contrib/pgcrypto', '@prisma/client', '@node-rs/argon2'],
  outfile: path.join(ROOT, 'dist/pglite-diag.cjs'),
  absWorkingDir: ROOT,
});

(async () => {
  const { TradeLinkPostgresManager } = require(path.join(ROOT, 'dist/pglite-diag.cjs'));
  try {
    const health = await TradeLinkPostgresManager.checkPostgresHealth();
    console.log('Health:', JSON.stringify(health, null, 2));
    process.exit(health.status === 'UP' ? 0 : 1);
  } catch (err) {
    console.error('INIT FAILED:', err && err.message ? err.message : err);
    process.exit(2);
  }
})();
