import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const FASTAPI_HOST = '127.0.0.1';
const FASTAPI_PORT = Number(process.env.FASTAPI_PORT || 8001);

let pythonProc: ChildProcess | null = null;

async function isFastApiHealthy(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: FASTAPI_HOST,
        port: FASTAPI_PORT,
        path: '/api/health',
        method: 'GET',
        timeout: 1000,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function resolvePythonExecutable(): string {
  const venvPython = path.resolve(__dirname, '.venv', 'bin', 'python3');
  if (fs.existsSync(venvPython)) {
    return venvPython;
  }
  return 'python3';
}

async function ensureFastApiRunning(): Promise<void> {
  if (await isFastApiHealthy()) {
    return;
  }

  pythonProc = spawn(
    resolvePythonExecutable(),
    [
      '-m',
      'uvicorn',
      'backend.main:app',
      '--host',
      FASTAPI_HOST,
      '--port',
      String(FASTAPI_PORT),
    ],
    {
      cwd: __dirname,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  pythonProc.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(`[FastAPI] ${chunk.toString()}`);
  });
  pythonProc.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(`[FastAPI] ${chunk.toString()}`);
  });
  pythonProc.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[FastAPI] exited with code ${code}`);
    }
    pythonProc = null;
  });

  const maxWaitMs = 20000;
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (await isFastApiHealthy()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  throw new Error('FastAPI backend did not become ready in time.');
}

function cleanup(): void {
  if (pythonProc && !pythonProc.killed) {
    pythonProc.kill('SIGTERM');
    pythonProc = null;
  }
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(0);
});
process.on('exit', cleanup);

async function startServer(): Promise<void> {
  await ensureFastApiRunning();

  const app = express();

  // Proxy /api/* directly to Python FastAPI backend
  app.use('/api', (req, res) => {
    const targetPath = `/api${req.url}`;
    const proxyReq = http.request(
      {
        hostname: FASTAPI_HOST,
        port: FASTAPI_PORT,
        path: targetPath,
        method: req.method,
        headers: {
          ...req.headers,
          host: `${FASTAPI_HOST}:${FASTAPI_PORT}`,
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      },
    );

    proxyReq.on('error', (err) => {
      console.error('FastAPI proxy error:', err.message);
      if (!res.headersSent) {
        res.status(502).json({ detail: 'Backend service is temporarily unavailable.' });
      }
    });

    req.pipe(proxyReq, { end: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMARTNET running on http://0.0.0.0:${PORT} (FastAPI on :${FASTAPI_PORT})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SMARTNET server:', err);
  cleanup();
  process.exit(1);
});
