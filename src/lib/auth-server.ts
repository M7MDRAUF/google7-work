import { NextRequest } from 'next/server';
import { adminAuth } from './firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName?: string | null;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export async function requireAuthenticatedUser(req: NextRequest): Promise<AuthenticatedUser> {
  const authHeader = req.headers.get('authorization');

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(token);
    } catch (error) {
      console.error('Firebase token verification failed:', error);
      throw new AuthError('Unauthorized: invalid or expired session token.', 401);
    }
    const email = decoded.email ?? 'owner@zadloop.local';
    await getOrCreateUser(decoded.uid, email, decoded.name ?? null);
    return {
      uid: decoded.uid,
      email,
      displayName: decoded.name ?? null,
    };
  }

  // Local Docker Compose single-owner localhost fallback (ONLY when explicitly opted in via env)
  if (process.env.ZADLOOP_LOCAL_OWNER_MODE === 'true') {
    const localEmail = process.env.ZADLOOP_LOCAL_OWNER_EMAIL || 'owner@localhost';
    const localUid = 'local-docker-owner';
    await getOrCreateUser(localUid, localEmail, 'Local Owner');
    return {
      uid: localUid,
      email: localEmail,
      displayName: 'Local Owner',
    };
  }

  throw new AuthError('Unauthorized: sign in with Google to access ZadLoop.', 401);
}
