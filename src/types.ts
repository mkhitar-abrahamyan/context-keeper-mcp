export const CONTEXT_FORMAT_VERSION = 5;
export const DEFAULT_CONTEXT_DIR_NAME = '.context';

export const SECTIONS = [
  'Goal',
  'Done',
  'Next actions',
  'Decisions',
  'Dead ends',
  'Open questions',
  'Notes',
] as const;

export type SectionName = (typeof SECTIONS)[number];

export const CARRIED_SECTIONS: readonly SectionName[] = [
  'Goal',
  'Next actions',
  'Decisions',
  'Dead ends',
  'Open questions',
];

export const STATUSES = ['in progress', 'blocked', 'ready for review', 'done'] as const;
export type RecordStatus = (typeof STATUSES)[number];

export const FIELDS = [
  'task',
  'agent',
  'session',
  'status',
  'started',
  'updated',
  'previous',
  'head',
  'fingerprint',
] as const;

export type MetaField = (typeof FIELDS)[number];

export const NOTE_SECTIONS = {
  done: 'Done',
  next: 'Next actions',
  decision: 'Decisions',
  'dead-end': 'Dead ends',
  question: 'Open questions',
  note: 'Notes',
} as const satisfies Record<string, SectionName>;

export type NoteKind = keyof typeof NOTE_SECTIONS;

export const WORKSPACE_START = '<!-- ctx:workspace start -->';
export const WORKSPACE_END = '<!-- ctx:workspace end -->';
export const NONE_MARKER = '- None yet.';

export interface ContextMeta {
  task?: string;
  agent?: string;
  session?: string;
  status?: string;
  started?: string;
  updated?: string;
  previous?: string;
  head?: string;
  fingerprint?: string;
  [key: string]: string | undefined;
}

export interface ContextRecord {
  file: string;
  meta: ContextMeta;
  body: string;
}

export interface SecretMatch {
  name: string;
  index: number;
  value: string;
  replacement: string;
}

export interface WorkspaceSnapshot {
  git: boolean;
  head?: string;
  branch?: string;
  subject?: string;
  status?: string[];
  stat?: string;
  fingerprint?: string;
}

export interface CheckEntry {
  task: string;
  agent: string;
  command: string;
  exit: number;
  ms: number;
  at: string;
  head: string;
  fingerprint: string;
  changedDuringRun: boolean;
}

export interface DescribedCheck {
  command: string;
  passed: boolean;
  exit: number;
  freshness: 'fresh' | 'stale-changed-during-run' | 'stale-changed-since' | 'unknown';
  at: string;
  summary: string;
}

export interface ContextPaths {
  dir: string;
  conversations: string;
  sessions: string;
  checks: string;
  index: string;
  brief: string;
  readme: string;
  script: string;
  errors: string;
  owner: string;
}

export interface ContextLocationOptions {
  projectDir?: string;
  contextDir?: string;
  allowedRoot?: string;
}

export interface RecordSelector {
  file?: string;
  session?: string;
  agent?: string;
  task?: string;
}

export interface ServerDefaults {
  defaultProjectDir?: string;
  defaultContextDir?: string;
  allowedRoot?: string;
  allowedCheckBins?: string[];
}
