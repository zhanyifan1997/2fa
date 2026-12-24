import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { VaultRepository } from '../db/types';
import { hashPassword, signToken, verifyPassword } from '../lib/crypto';
import { requireAuth, SESSION_COOKIE_NAME } from '../middleware/auth';

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, '用户名至少 2 个字符')
    .max(32, '用户名最多 32 个字符')
    .regex(/^[a-zA-Z0-9_.-]+$/, '用户名仅支持字母、数字、下划线、点或连字符'),
  displayName: z.string().trim().max(40, '昵称最多 40 个字符').optional(),
  password: z
    .string()
    .min(6, '密码长度至少为 6 位')
    .max(128, '密码长度不能超过 128 位'),
});

const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名'),
  password: z.string().min(1, '请输入密码'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
  newPassword: z
    .string()
    .min(6, '新密码长度至少为 6 位')
    .max(128, '新密码长度不能超过 128 位'),
});

const COOKIE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

export function createAuthRouter(options: {
  repo: VaultRepository;
  jwtSecret: string;
  cookieSecure: boolean;
}) {
  const { repo, jwtSecret, cookieSecure } = options;
  const router = Router();

  const setSessionCookie = (res: import('express').Response, token: string) => {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: cookieSecure,
      maxAge: COOKIE_MAX_AGE_MS,
      path: '/',
    });
  };

  router.post('/register', async (req, res, next) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }

      const { username, password } = parsed.data;
      const displayName = parsed.data.displayName || username;
      const existing = await repo.findUserByUsername(username);
      if (existing) {
        res.status(409).json({ error: '该用户名已被注册' });
        return;
      }

      const user = await repo.createUser({
        id: crypto.randomUUID(),
        username,
        displayName,
        passwordHash: hashPassword(password),
      });

      const token = signToken({ id: user.id, username: user.username }, jwtSecret);
      setSessionCookie(res, token);

      res.status(201).json({
        token,
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          createdAt: user.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }

      const { username, password } = parsed.data;
      const user = await repo.findUserByUsername(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: '用户名或密码错误' });
        return;
      }

      const token = signToken({ id: user.id, username: user.username }, jwtSecret);
      setSessionCookie(res, token);

      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          createdAt: user.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const user = await repo.findUserById(req.user!.id);
      if (!user) {
        res.status(401).json({ error: '账户不存在或已失效' });
        return;
      }
      res.json({
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          createdAt: user.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/password', requireAuth, async (req, res, next) => {
    try {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }
      const user = await repo.findUserById(req.user!.id);
      if (!user) {
        res.status(401).json({ error: '账户不存在' });
        return;
      }
      if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
        res.status(400).json({ error: '当前密码不正确' });
        return;
      }
      await repo.updateUserPassword(user.id, hashPassword(parsed.data.newPassword));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
