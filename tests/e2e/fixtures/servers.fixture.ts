import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { test as base } from '@playwright/test';

export interface E2EServerContext {
  webBaseUrl: string;
  apiBaseUrl: string;
  metricsToken: string;
}

export interface E2EWorkerFixtures {
  e2eServers: E2EServerContext;
  webBaseUrl: string;
  apiBaseUrl: string;
  metricsToken: string;
}

interface ManagedProcess {
  name: string;
  child: ChildProcess;
  outputTail: string[];
}

const DEFAULT_METRICS_TOKEN = 'e2e-metrics-scrape-token-32chars-01';
const MAX_OUTPUT_LINES = 80;

async function allocateEphemeralPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to bind ephemeral TCP port on 127.0.0.1')));
        return;
      }
      const { port } = address;
      server.close((closeErr) => {
        if (closeErr) {
          reject(closeErr);
          return;
        }
        resolve(port);
      });
    });
  });
}

function appendTail(buffer: string[], chunk: Buffer | string): void {
  const lines = chunk.toString('utf8').split(/\r?\n/).filter((line) => line.length > 0);
  for (const line of lines) {
    buffer.push(line);
    if (buffer.length > MAX_OUTPUT_LINES) {
      buffer.shift();
    }
  }
}

function spawnNodeScript(
  name: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv
): ManagedProcess {
  const child = spawn(process.execPath, args, {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });

  const outputTail: string[] = [];
  child.stdout?.on('data', (chunk: Buffer) => appendTail(outputTail, chunk));
  child.stderr?.on('data', (chunk: Buffer) => appendTail(outputTail, chunk));

  return { name, child, outputTail };
}

async function pollHttpOk(
  url: string,
  timeoutMs: number,
  proc: ManagedProcess
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'No response yet';

  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      throw new Error(
        `${proc.name} exited prematurely with code ${proc.child.exitCode}.\nOutput tail:\n${proc.outputTail.join('\n')}`
      );
    }

    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.status === 200) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${proc.name} at ${url} (last error: ${lastError}).\nOutput tail:\n${proc.outputTail.join('\n')}`
  );
}

async function terminateProcessTree(proc: ManagedProcess): Promise<void> {
  const { child } = proc;
  if (child.exitCode !== null || child.pid === undefined) {
    return;
  }

  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }

  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }

  const exitedGracefully = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

  if (!exitedGracefully) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }
}

export const serversTest = base.extend<Record<never, never>, E2EWorkerFixtures>({
  e2eServers: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const workspaceRoot = process.cwd();
      const metricsToken = process.env.METRICS_SCRAPE_TOKEN?.trim() || DEFAULT_METRICS_TOKEN;
      const useDist = process.env.E2E_USE_DIST === '1';

      const overrideWebUrl = process.env.E2E_BASE_URL?.trim();
      const overrideApiUrl = process.env.E2E_API_URL?.trim();

      const webPort = overrideWebUrl ? null : await allocateEphemeralPort();
      const apiPort = overrideApiUrl ? null : await allocateEphemeralPort();

      const webBaseUrl = overrideWebUrl || `http://127.0.0.1:${webPort}`;
      const apiBaseUrl = overrideApiUrl || `http://127.0.0.1:${apiPort}`;

      const spawnedProcesses: ManagedProcess[] = [];
      const persistentStatePath = path.join(
        workspaceRoot,
        'dist',
        '.tradelink-pg16-persistent-state.json'
      );
      const stateExistedBefore = fs.existsSync(persistentStatePath);

      try {
        if (!overrideApiUrl && apiPort !== null) {
          const serverEntryArgs = useDist
            ? [path.join(workspaceRoot, 'dist', 'server.cjs')]
            : [
                path.join(workspaceRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
                path.join(workspaceRoot, 'src', 'server', 'server.ts'),
              ];

          const apiProc = spawnNodeScript('Express API Server', serverEntryArgs, workspaceRoot, {
            ...process.env,
            NODE_ENV: 'development',
            HOST: '127.0.0.1',
            PORT: String(apiPort),
            RATE_LIMIT_AUTH_MAX: '1000',
            RATE_LIMIT_API_MAX: '5000',
            RATE_LIMIT_AI_MAX: '500',
            RATE_LIMIT_EXPORT_MAX: '500',
            RATE_LIMIT_TRANSLATION_MAX: '500',
            METRICS_SCRAPE_TOKEN: metricsToken,
            CORS_ALLOWED_ORIGINS: webBaseUrl,
          });
          spawnedProcesses.push(apiProc);

          await pollHttpOk(`${apiBaseUrl}/api/v1/health`, 75_000, apiProc);
        }

        if (!overrideWebUrl && webPort !== null) {
          const viteBinPath = path.join(workspaceRoot, 'node_modules', 'vite', 'bin', 'vite.js');
          const viteArgs = useDist
            ? [viteBinPath, 'preview', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort']
            : [viteBinPath, '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'];

          const viteProc = spawnNodeScript('Vite Web Server', viteArgs, workspaceRoot, {
            ...process.env,
            VITE_API_URL: apiBaseUrl,
          });
          spawnedProcesses.push(viteProc);

          await pollHttpOk(`${webBaseUrl}/`, 30_000, viteProc);
        }

        await use({
          webBaseUrl,
          apiBaseUrl,
          metricsToken,
        });
      } finally {
        for (const proc of spawnedProcesses.reverse()) {
          await terminateProcessTree(proc);
        }

        if (!stateExistedBefore && fs.existsSync(persistentStatePath)) {
          try {
            fs.unlinkSync(persistentStatePath);
          } catch {
            // Best-effort cleanup of ephemeral PGlite state file
          }
        }
      }
    },
    { scope: 'worker', timeout: 120_000 },
  ],

  webBaseUrl: [
    async ({ e2eServers }, use) => {
      await use(e2eServers.webBaseUrl);
    },
    { scope: 'worker', timeout: 120_000 },
  ],

  apiBaseUrl: [
    async ({ e2eServers }, use) => {
      await use(e2eServers.apiBaseUrl);
    },
    { scope: 'worker', timeout: 120_000 },
  ],

  metricsToken: [
    async ({ e2eServers }, use) => {
      await use(e2eServers.metricsToken);
    },
    { scope: 'worker', timeout: 120_000 },
  ],
});
