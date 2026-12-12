import { authenticateToken } from '../services/authService.js';
import { unauthorized } from '../utils/httpError.js';

/** Requires `Authorization: Bearer <token>` from a signed-in site admin. */
export async function requireAdmin(req, _res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized('Sign in to continue.');
  req.admin = await authenticateToken(token);
  next();
}
