import esbuild from 'esbuild';
import path from 'node:path';

const entry = path.resolve(process.cwd(), 'src/preload/index.ts');
const outfile = path.resolve(process.cwd(), 'dist-electron/preload/index.js');

await esbuild.build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
});
