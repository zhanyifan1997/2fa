import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { loadConfig } from './config';
import { createRepository } from './db';

function getLocalLanAddresses(): string[] {
  const result: string[] = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        result.push(net.address);
      }
    }
  }
  return result;
}

async function main() {
  const config = loadConfig();
  const repo = createRepository(config);
  await repo.init();

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidateStaticDir = path.resolve(currentDir, '../client');

  const app = createApp({
    repo,
    encryptionKey: config.encryptionKey,
    jwtSecret: config.jwtSecret,
    cookieSecure: config.cookieSecure,
    staticDir: candidateStaticDir,
  });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log('');
    console.log('  ChronoKey (时钥) 2FA 服务已启动');
    console.log(`  数据库模式 : ${repo.dialect.toUpperCase()}`);
    console.log(`  本地访问   : http://localhost:${config.port}`);
    for (const ip of getLocalLanAddresses()) {
      console.log(`  手机/局域网: http://${ip}:${config.port}`);
    }
    console.log('');
  });

  const shutdown = async () => {
    server.close();
    await repo.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('服务启动失败:', err);
  process.exit(1);
});
