import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../lib/crypto';
import type { VaultRepository } from '../db/types';

export const SESSION_COOKIE_NAME = 'chronokey_session';

export interface AuthenticatedUser {
  id: string;
  username: string;
  displayName: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  return null;
}

export function attachAuth(repo: VaultRepository, jwtSecret: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractToken(req);
      if (!token) {
        return next();
      }
      const payload = verifyToken(token, jwtSecret);
      if (!payload) {
        return next();
      }
      const user = await repo.findUserById(payload.sub);
      if (user) {
        req.user = {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
        };
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: '请先登录后再操作' });
    return;
  }
  next();
}
