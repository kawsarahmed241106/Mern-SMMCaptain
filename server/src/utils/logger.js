// Small structured logger; swap for pino/winston later without touching callers.
const silent = process.env.NODE_ENV === 'test';
const stamp = () => new Date().toISOString();

export const logger = {
  info: (...args) => { if (!silent) console.log(stamp(), 'INFO', ...args); },
  warn: (...args) => { if (!silent) console.warn(stamp(), 'WARN', ...args); },
  error: (...args) => { if (!silent) console.error(stamp(), 'ERROR', ...args); }
};
