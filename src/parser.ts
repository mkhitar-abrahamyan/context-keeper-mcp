import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import {
  FIELDS,
  WORKSPACE_END,
  WORKSPACE_START,
  type ContextMeta,
  type ContextRecord,
} from './types.js';

export function writeFileAtomic(filePath: string, content: string): void {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, content, 'utf8');
    renameSync(tmp, filePath);
  } catch {
    try {
      unlinkSync(tmp);
    } catch {
      // ignore cleanup errors
    }
    writeFileSync(filePath, content, 'utf8');
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');

export function stamp(date = new Date()): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${ms}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

export function human(value: string | Date | undefined): string {
  const date = value instanceof Date ? value : new Date(value ?? '');
  if (Number.isNaN(date.getTime())) return String(value ?? '');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ago(value: string | undefined): string {
  const seconds = (Date.now() - Date.parse(value ?? '')) / 1000;
  if (!(seconds >= 90)) return 'just now';
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 129600) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

export function slug(text: string | undefined): string {
  return (
    String(text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'general'
  );
}

export function readRecord(file: string): ContextRecord {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const meta: ContextMeta = {};
  for (const line of front ? front[1].split('\n') : []) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      meta[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
  }
  return {
    file,
    meta,
    body: front ? text.slice(front[0].length) : text,
  };
}

export function serializeRecord(record: ContextRecord): string {
  const front = FIELDS.filter((key) => record.meta[key]).map((key) => `${key}: ${record.meta[key]}`);
  return `---\n${front.join('\n')}\n---\n${record.body}`;
}

export function writeRecord(record: ContextRecord): void {
  writeFileAtomic(record.file, serializeRecord(record));
}

export function recordTime(record: ContextRecord): number {
  return Date.parse(record.meta.updated || record.meta.started || '') || 0;
}

const isHeading = (line: string, name: string): boolean =>
  line.trim().toLowerCase() === `## ${name}`.toLowerCase();

function sectionBounds(lines: string[], name: string): { start: number; end: number } | undefined {
  const start = lines.findIndex((line) => isHeading(line, name));
  if (start === -1) return undefined;
  const end = lines.findIndex(
    (line, i) => i > start && (line.startsWith('## ') || line.startsWith('<!-- ctx:')),
  );
  return { start, end: end === -1 ? lines.length : end };
}

export function getSection(body: string, name: string): string {
  const lines = body.split('\n');
  const bounds = sectionBounds(lines, name);
  return bounds ? lines.slice(bounds.start + 1, bounds.end).join('\n').trim() : '';
}

export function setSection(body: string, name: string, content: string): string {
  const lines = body.split('\n');
  const bounds = sectionBounds(lines, name);
  if (bounds) {
    lines.splice(bounds.start + 1, bounds.end - bounds.start - 1, '', content, '');
  } else {
    const at = lines.findIndex((line) => line.startsWith(WORKSPACE_START));
    lines.splice(at === -1 ? lines.length : at, 0, `## ${name}`, '', content, '');
  }
  return lines.join('\n');
}

export function narrative(body: string): string {
  return body.includes(WORKSPACE_START) ? body.slice(0, body.indexOf(WORKSPACE_START)) : body;
}

export function setWorkspaceBlock(body: string, block: string): string {
  const wrapped = `${WORKSPACE_START}\n${block}\n${WORKSPACE_END}\n`;
  const start = body.indexOf(WORKSPACE_START);
  const end = body.indexOf(WORKSPACE_END);
  if (start !== -1 && end > start) {
    return body.slice(0, start) + wrapped + body.slice(end + WORKSPACE_END.length).replace(/^\n/, '');
  }
  return `${body.replace(/\s*$/, '')}\n\n${wrapped}`;
}

export function lineOfIndex(record: ContextRecord, index: number): number {
  const front = FIELDS.filter((key) => record.meta[key]).length + 2;
  return front + record.body.slice(0, index).split('\n').length;
}
