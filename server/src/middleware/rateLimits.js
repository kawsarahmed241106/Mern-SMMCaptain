import rateLimit from 'express-rate-limit';

const limiter = (windowMinutes, limit, message) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: message }
});

export const loginLimiter = limiter(15, 10, 'Too many sign-in attempts. Try again in 15 minutes.');
export const checkoutLimiter = limiter(10, 30, 'Too many payment requests. Please wait a few minutes and try again.');
export const trackLimiter = limiter(5, 60, 'Too many searches. Please wait a few minutes and try again.');
export const apiLimiter = limiter(1, 300, 'Too many requests. Please slow down.');
