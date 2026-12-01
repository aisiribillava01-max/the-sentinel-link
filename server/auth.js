/**
 * JWT authentication and Role-Based Access Control (command, officer, family).
 */

import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { writeAuditLog } from './db.js';

export function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0) {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production (NODE_ENV=production)');
  }
  return 'sentinel-link-dev-jwt-secret';
}

export function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      displayName: user.display_name || user.displayName,
      linkedSoldierId: user.linked_soldier_id || user.linkedSoldierId || null,
    },
    getJwtSecret(),
    { expiresIn: '12h' }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, getJwtSecret());
}

export function authenticateUser(db, username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user) return null;
  const ok = bcrypt.compareSync(password, user.password_hash);
  if (!ok) return null;
  const token = signToken(user);
  writeAuditLog(db, {
    username: user.username,
    role: user.role,
    action: 'AUTH_LOGIN',
    targetType: 'user',
    targetId: user.username,
  });
  return {
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      displayName: user.display_name,
      linkedSoldierId: user.linked_soldier_id,
    },
  };
}

export function createLoginHandler(db) {
  return (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const result = authenticateUser(db, username, password);
    if (!result) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    return res.json(result);
  };
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    req.user = verifyToken(header.slice(7));
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: requires role ${allowedRoles.join(' or ')}`,
      });
    }
    return next();
  };
}
