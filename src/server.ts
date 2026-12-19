import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  addContextNote,
  ContextError,
  initContext,
  listContextRecords,
  readContextResourceFile,
  resumeContext,
  runCheckRecord,
  saveContext,
  searchContextRecords,
  startContext,
  updateContextSection,
} from './store.js';
import {
  NOTE_SECTIONS,
  SECTIONS,
  STATUSES,
  type NoteKind,
  type RecordStatus,
  type SectionName,
  type ServerDefaults,
} from './types.js';

function jsonResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const payload =
    err instanceof ContextError
      ? { error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) }
      : { error: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : String(err) };
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function withHandling<T>(fn: () => T) {
  try {
    return jsonResult(fn());
  } catch (err) {
    return errorResult(err);
  }
}

export function createContextKeeperServer(defaults: ServerDefaults = {}): McpServer {
  const server = new McpServer({
    name: 'context-keeper-mcp',
    version: '0.1.0',
  });

  const loc = (args: { projectDir?: string; contextDir?: string }) => ({
    projectDir: args.projectDir ?? defaults.defaultProjectDir,
    contextDir: args.contextDir ?? defaults.defaultContextDir,
    allowedRoot: defaults.allowedRoot,
  });

  const locationFields = {
    projectDir: z
      .string()
      .optional()
      .describe('Project directory path (defaults to server cwd or git root)'),
    contextDir: z
      .string()
      .optional()
      .describe('Optional central context root directory (<contextDir>/<project>/)'),
  };

  const selectorFields = {
    file: z.string().optional().describe('Relative or absolute path to the conversation record'),
    session: z.string().optional().describe('Session ID owning the conversation record'),
    agent: z.string().optional().describe('Agent slug filter'),
    task: z.string().optional().describe('Task slug filter'),
  };

  server.tool(
    'ctx_init',
    'Initialize .context/ (or a central contextDir) with .gitignore and README.md',
    { ...locationFields },
    async (args) => withHandling(() => initContext(loc(args))),
  );

  server.tool(
    'ctx_start',
    'Start a new conversation record (carrying over Goal, Next actions, Decisions, Dead ends, Open questions) or reuse an existing session record',
    {
      ...locationFields,
      task: z.string().optional().describe('Short task name (defaults to latest open task or "general")'),
      agent: z.string().optional().describe('Agent/tool name (e.g. antigravity, claude-code, codex)'),
      session: z.string().optional().describe('Stable session ID so repeated starts reuse the same record'),
      goal: z.string().optional().describe('Optional initial Goal text'),
    },
    async (args) =>
      withHandling(() =>
        startContext({
          ...loc(args),
          task: args.task,
          agent: args.agent,
          session: args.session,
          goal: args.goal,
        }),
      ),
  );

  server.tool(
    'ctx_resume',
    'Resume the latest open record (or a specific file/session/task), returning git drift, check freshness, structured sections, and Markdown brief',
    {
      ...locationFields,
      ...selectorFields,
      full: z.boolean().optional().describe('Return full section text without line truncation'),
    },
    async (args) =>
      withHandling(() =>
        resumeContext({
          ...loc(args),
          file: args.file,
          session: args.session,
          agent: args.agent,
          task: args.task,
          full: args.full,
        }),
      ),
  );

  server.tool(
    'ctx_note',
    'Append a bullet item to Done, Next actions, Decisions, Dead ends, Open questions, or Notes. Refuses secrets unless mask=true.',
    {
      ...locationFields,
      ...selectorFields,
      kind: z
        .enum(Object.keys(NOTE_SECTIONS) as [NoteKind, ...NoteKind[]])
        .describe('Section kind: done | next | decision | dead-end | question | note'),
      text: z.string().min(1).describe('Note text to append'),
      mask: z.boolean().optional().describe('Replace detected secrets with ••• instead of refusing'),
    },
    async (args) =>
      withHandling(() =>
        addContextNote({
          ...loc(args),
          file: args.file,
          session: args.session,
          agent: args.agent,
          task: args.task,
          kind: args.kind,
          text: args.text,
          mask: args.mask,
        }),
      ),
  );

  server.tool(
    'ctx_update_section',
    'Replace an entire section (Goal, Done, Next actions, Decisions, Dead ends, Open questions, Notes) in a conversation record',
    {
      ...locationFields,
      ...selectorFields,
      section: z
        .enum(SECTIONS as unknown as [SectionName, ...SectionName[]])
        .describe('Target Markdown section heading'),
      content: z.string().describe('New Markdown content for the section'),
      mask: z.boolean().optional().describe('Replace detected secrets with ••• instead of refusing'),
    },
    async (args) =>
      withHandling(() =>
        updateContextSection({
          ...loc(args),
          file: args.file,
          session: args.session,
          agent: args.agent,
          task: args.task,
          section: args.section,
          content: args.content,
          mask: args.mask,
        }),
      ),
  );

  server.tool(
    'ctx_save',
    'Refresh git head/fingerprint, validate against secrets, optionally update status, and regenerate index.md and BRIEF.md',
    {
      ...locationFields,
      ...selectorFields,
      status: z
        .enum(STATUSES as unknown as [RecordStatus, ...RecordStatus[]])
        .optional()
        .describe('Update status: in progress | blocked | ready for review | done'),
      mask: z.boolean().optional().describe('Replace detected secrets with ••• instead of refusing'),
    },
    async (args) =>
      withHandling(() =>
        saveContext({
          ...loc(args),
          file: args.file,
          session: args.session,
          agent: args.agent,
          task: args.task,
          status: args.status,
          mask: args.mask,
        }),
      ),
  );

  server.tool(
    'ctx_list',
    'List all context records in the project with task, status, updated time, and check freshness counts',
    { ...locationFields },
    async (args) => withHandling(() => listContextRecords(loc(args))),
  );

  server.tool(
    'ctx_check_record',
    'Run a verification command (no shell) and record pass/fail in checks.jsonl against the pre-run code fingerprint',
    {
      ...locationFields,
      ...selectorFields,
      executable: z.string().min(1).describe('Executable binary to run directly (e.g. node, npm, git)'),
      args: z.array(z.string()).optional().describe('Command arguments array (executed without a shell)'),
      timeoutMs: z.number().int().min(1000).max(300000).optional().describe('Timeout in ms (default 60000)'),
    },
    async (args) =>
      withHandling(() =>
        runCheckRecord({
          ...loc(args),
          file: args.file,
          session: args.session,
          agent: args.agent,
          task: args.task,
          executable: args.executable,
          args: args.args,
          timeoutMs: args.timeoutMs,
          allowedCheckBins: defaults.allowedCheckBins,
        }),
      ),
  );

  server.tool(
    'ctx_search',
    'Search across all historical conversation records (Decisions, Dead ends, Done, Next actions, Notes) by keyword and optional section/task filter',
    {
      ...locationFields,
      query: z.string().min(1).describe('Case-insensitive keyword or phrase to search'),
      section: z
        .enum(SECTIONS as unknown as [SectionName, ...SectionName[]])
        .optional()
        .describe('Optional section filter (e.g. Decisions, Dead ends)'),
      task: z.string().optional().describe('Optional task slug filter'),
      limit: z.number().int().min(1).max(100).optional().describe('Max matches returned (default 20)'),
    },
    async (args) =>
      withHandling(() =>
        searchContextRecords({
          ...loc(args),
          query: args.query,
          section: args.section,
          task: args.task,
          limit: args.limit,
        }),
      ),
  );

  server.resource(
    'context-brief',
    'context://brief',
    { description: 'Latest open task brief (.context/BRIEF.md)', mimeType: 'text/markdown' },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: readContextResourceFile('brief', loc({})),
        },
      ],
    }),
  );

  server.resource(
    'context-index',
    'context://index',
    { description: 'Index table of all conversation records (.context/index.md)', mimeType: 'text/markdown' },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: readContextResourceFile('index', loc({})),
        },
      ],
    }),
  );

  return server;
}
