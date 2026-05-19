export interface AdminUser {
  id: string;
  email: string;
  passwordHash: string;
  role: 'admin';
}

export interface AdminTokenPayload {
  sub: string;
  email: string;
  role: 'admin';
}

declare global {
  namespace Express {
    interface Request {
      admin?: AdminTokenPayload;
    }
  }
}
