import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { VaultRepository } from './db/types';
import { attachAuth } from './middleware/auth';
import { createAuthRouter } from './routes/auth';
import { createOtpRouter } from './routes/otp';
import { createVaultRouter } from './routes/vault';

export interface CreateAppOptions {
  repo: VaultRepository;
  encryptionKey: Buffer;
  jwtSecret: string;
  cookieSecure?: boolean;
  staticDir?: string;
}

export function createApp(options: CreateAppOptions) {
  const {
    repo,
    encryptionKey,
    jwtSecret,
    cookieSecure = false,
    staticDir,
  } = options;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(attachAuth(repo, jwtSecret));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      dialect: repo.dialect,
      serverTimeMs: Date.now(),
    });
  });

  app.get('/api/time', (_req, res) => {
    res.json({ serverTimeMs: Date.now() });
  });

  app.use('/api/otp', createOtpRouter());
  app.use(
    '/api/auth',
    createAuthRouter({ repo, jwtSecret, cookieSecure })
  );
  app.use(
    '/api/vault',
    createVaultRouter({ repo, encryptionKey })
  );

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API 接口不存在' });
  });

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, { maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexFile = path.join(staticDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server error]', err);
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: '请求体 JSON 格式错误' });
      return;
    }
    res.status(500).json({ error: '服务器内部错误' });
  });

  return app;
}
