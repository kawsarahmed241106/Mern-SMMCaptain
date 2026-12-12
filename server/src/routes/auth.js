import { Router } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/rateLimits.js';
import { loginAdmin } from '../services/authService.js';

const router = Router();

router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};
  res.json(await loginAdmin(email, password));
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ admin: { id: req.admin.id, email: req.admin.email, role: req.admin.role } });
});

export default router;
