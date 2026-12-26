// Hides common kinds of secret before anything is saved or shown.
// It works on patterns, so it can miss a secret in an unusual form.
const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden]'],
  [/\b(sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g, '[hidden]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,})/g, '[hidden]'],
  [/\bxox[a-z]-[A-Za-z0-9-]{10,}/g, '[hidden]'],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '[hidden]'],
  [/\bAIza[A-Za-z0-9_-]{30,}/g, '[hidden]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[hidden]'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [hidden]'],
  [/(:\/\/[^\s:/@]*:)[^\s@/]+@/g, '$1[hidden]@'],
  [/([A-Za-z0-9_-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)[A-Za-z0-9_-]*["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&,;]+)/gi, '$1[hidden]'],
  [/(--(?:password|token|secret|api-key)\s+)("[^"]*"|'[^']*'|\S+)/gi, '$1[hidden]'],
];

export const redact = (text) => RULES.reduce((t, [find, put]) => t.replace(find, put), String(text ?? ''));

export const short = (text, max) => {
  const t = redact(text).replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
