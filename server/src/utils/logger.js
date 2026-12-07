// Minimal structured logger — no external dependency.
const level = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug');
const order = { error: 0, warn: 1, info: 2, debug: 3 };
function log(lvl, msg, meta) {
  if (order[lvl] > order[level]) return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level: lvl, msg, ...(meta ? { meta } : {}) });
  if (lvl === 'error') console.error(line); else console.log(line);
}
export const logger = {
  info: (msg, meta) => log('info', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  error: (msg, meta) => log('error', msg, meta),
  debug: (msg, meta) => log('debug', msg, meta),
};
export default logger;
