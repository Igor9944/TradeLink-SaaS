const esbuild = require('esbuild');
const files = [
  'src/server/services/domain.services.ts',
  'src/server/controllers/domain.controllers.ts',
  'src/server/app.ts',
  'src/server/api.routes.ts',
  'src/services/copilotEngine.ts',
  'src/services/translation/hybridEngine.ts',
  'src/services/translation/translationRepository.ts',
  'src/services/adminAdvancedEngine.ts',
  'src/services/integrations/roomLive.service.ts',
  'src/pages/AdminWorkspacePages.tsx',
];
let ok = true;
for (const f of files) {
  try {
    esbuild.buildSync({
      entryPoints: [f],
      bundle: false,
      platform: 'node',
      target: 'node20',
      write: false,
      loader: { '.tsx': 'tsx', '.ts': 'ts' },
    });
    console.log('OK:', f);
  } catch (e) {
    const msg = String(e).split('\n').slice(0, 3).join(' ');
    console.error('FAIL:', f, '-', msg);
    ok = false;
  }
}
console.log(ok ? '\nTous les fichiers compilent OK.' : '\nErreurs de compilation détectées.');
process.exit(ok ? 0 : 1);
