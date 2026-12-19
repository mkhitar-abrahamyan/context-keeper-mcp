import type { SecretMatch } from './types.js';

const SECRET_PATTERNS: ReadonlyArray<readonly [string, RegExp, string]> = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '•••'],
  ['an AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '•••'],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g, '•••'],
  ['an API key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, '•••'],
  ['a Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '•••'],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}/g, '•••'],
  ['a Stripe key', /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g, '•••'],
  ['a JWT', /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '•••'],
  ['a bearer token', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/g, 'Bearer •••'],
  ['credentials in a URL', /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, '$1•••@'],
];

const ASSIGNMENT =
  /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key)\b\s*[:=]\s*["']?([^\s"'`,;()]{8,})/gi;
const REFERENCE = /^(process\.env|import\.meta\.env|os\.environ|env\.|\$|<|\{|\*|•)/i;

export function findSecrets(text: string): SecretMatch[] {
  const found: SecretMatch[] = [];
  for (const [name, pattern, replacement] of SECRET_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      const single = new RegExp(pattern.source, pattern.flags.replace('g', ''));
      found.push({
        name,
        index,
        value: match[0],
        replacement: match[0].replace(single, replacement),
      });
    }
  }
  for (const match of text.matchAll(ASSIGNMENT)) {
    const value = match[2];
    if (!value || REFERENCE.test(value) || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
      continue;
    }
    const index = (match.index ?? 0) + match[0].length - value.length;
    found.push({
      name: `a ${match[1].toLowerCase()} value`,
      index,
      value,
      replacement: '•••',
    });
  }
  found.sort((a, b) => a.index - b.index || b.value.length - a.value.length);
  return found.filter(
    (item, i) => !found.slice(0, i).some((earlier) => item.index < earlier.index + earlier.value.length),
  );
}

export function maskSecrets(text: string, found: readonly SecretMatch[]): string {
  let out = text;
  for (const item of [...found].sort((a, b) => b.index - a.index)) {
    out = out.slice(0, item.index) + item.replacement + out.slice(item.index + item.value.length);
  }
  return out;
}

export function maskText(text: string): string {
  return maskSecrets(text, findSecrets(text));
}
