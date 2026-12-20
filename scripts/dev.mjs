import { spawn } from 'node:child_process';
import { createServer } from 'vite';

async function start() {
  const server = await createServer({ configFile: 'vite.config.ts' });
  await server.listen();
  const address = server.httpServer?.address();
  const port = typeof address === 'object' && address ? address.port : 5173;
  const url = `http://localhost:${port}`;

  const tsc = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:main'], {
    stdio: 'inherit',
  });
  await new Promise((resolve, reject) => {
    tsc.on('exit', (code) => (code === 0 ? resolve(undefined) : reject(new Error(`tsc exit ${code}`))));
  });

  const electron = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['electron', '.'],
    {
      stdio: 'inherit',
      env: { ...process.env, VITE_DEV_SERVER_URL: url },
    },
  );
  electron.on('exit', async (code) => {
    await server.close();
    process.exit(code ?? 0);
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
