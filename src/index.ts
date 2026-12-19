#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { gitText } from './git.js';
import { createContextKeeperServer } from './server.js';
import { DEFAULT_ALLOWED_CHECK_BINS } from './store.js';

function parseAllowedBins(raw?: string): string[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function runDoctor(): void {
  const entryPath = fileURLToPath(import.meta.url).replace(/\\/g, '/');
  const gitVer = gitText(['--version'], process.cwd())?.trim();
  const allowedBins = parseAllowedBins(process.env.CONTEXT_ALLOWED_CHECK_BINS);

  console.log('context-keeper-mcp doctor\n');
  console.log(`- Node.js: ${process.version}`);
  console.log(`- Git: ${gitVer ?? 'not found (records still work, without git drift/freshness)'}`);
  console.log(`- Default projectDir: ${process.env.CONTEXT_PROJECT_DIR || '(cwd)'}`);
  console.log(`- Default contextDir: ${process.env.CONTEXT_DIR || '(.context/ inside project)'}`);
  console.log(`- Allowed root jail: ${process.env.CONTEXT_ALLOWED_ROOT || '(unrestricted)'}`);
  console.log(`- Allowed check binaries: ${(allowedBins ?? DEFAULT_ALLOWED_CHECK_BINS).join(', ')}`);

  console.log('\nReady-to-paste MCP client config:\n');
  console.log(
    JSON.stringify(
      {
        mcpServers: {
          'context-keeper': {
            command: 'node',
            args: [entryPath],
          },
        },
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  if (process.argv.includes('--doctor')) {
    runDoctor();
    return;
  }

  const server = createContextKeeperServer({
    defaultProjectDir: process.env.CONTEXT_PROJECT_DIR || undefined,
    defaultContextDir: process.env.CONTEXT_DIR || undefined,
    allowedRoot: process.env.CONTEXT_ALLOWED_ROOT || undefined,
    allowedCheckBins: parseAllowedBins(process.env.CONTEXT_ALLOWED_CHECK_BINS),
  });

  const transport = new StdioServerTransport();
  const cleanup = () => process.exit(0);
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  await server.connect(transport);
}

main().catch((err) => {
  console.error('context-keeper-mcp fatal error:', err);
  process.exit(1);
});
