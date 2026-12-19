import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fileURLToPath } from 'node:url';
import { createContextKeeperServer } from '../server.js';

describe('context-keeper-mcp E2E over InMemoryTransport', () => {
  let tempDir: string;
  let client: Client;

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-keeper-e2e-'));
    const server = createContextKeeperServer({
      defaultProjectDir: tempDir,
      allowedRoot: tempDir,
    });
    client = new Client({ name: 'ctx-e2e-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  after(async () => {
    await client.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('lists all expected tools', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const expected of [
      'ctx_init',
      'ctx_start',
      'ctx_resume',
      'ctx_note',
      'ctx_update_section',
      'ctx_save',
      'ctx_list',
      'ctx_check_record',
      'ctx_search',
    ]) {
      assert.ok(names.includes(expected), `Missing tool: ${expected}`);
    }
  });

  it('runs start -> note -> search -> check(npm) -> save -> resume -> resources over MCP', async () => {
    const startRes = await client.callTool({
      name: 'ctx_start',
      arguments: { task: 'mcp-test', agent: 'antigravity', session: 'e2e-1', goal: 'Ship MCP' },
    });
    assert.equal(startRes.isError, undefined);
    const started = JSON.parse((startRes.content as Array<{ text: string }>)[0].text);
    assert.equal(started.task, 'mcp-test');

    const noteRes = await client.callTool({
      name: 'ctx_note',
      arguments: { session: 'e2e-1', kind: 'done', text: 'Implemented server tools' },
    });
    assert.equal(noteRes.isError, undefined);

    const decisionRes = await client.callTool({
      name: 'ctx_note',
      arguments: { session: 'e2e-1', kind: 'decision', text: 'Chosen atomic writes for record safety' },
    });
    assert.equal(decisionRes.isError, undefined);

    const searchRes = await client.callTool({
      name: 'ctx_search',
      arguments: { query: 'atomic writes', section: 'Decisions' },
    });
    assert.equal(searchRes.isError, undefined);
    const searched = JSON.parse((searchRes.content as Array<{ text: string }>)[0].text);
    assert.equal(searched.totalReturned, 1);
    assert.equal(searched.matches[0].section, 'Decisions');

    // Verify Windows npm shim resolution without shell:true
    const checkRes = await client.callTool({
      name: 'ctx_check_record',
      arguments: { session: 'e2e-1', executable: 'npm', args: ['--version'] },
    });
    assert.equal(checkRes.isError, undefined);
    const checked = JSON.parse((checkRes.content as Array<{ text: string }>)[0].text);
    assert.equal(checked.passed, true);

    // Reject file passed as projectDir
    const filePath = path.join(tempDir, 'not-a-dir.txt');
    fs.writeFileSync(filePath, 'hi', 'utf8');
    const badDirRes = await client.callTool({
      name: 'ctx_list',
      arguments: { projectDir: filePath },
    });
    assert.equal(badDirRes.isError, true);

    const secretRes = await client.callTool({
      name: 'ctx_note',
      arguments: { session: 'e2e-1', kind: 'note', text: 'ghp_1234567890abcdefghijklmnopqrstuvwxyz' },
    });
    assert.equal(secretRes.isError, true);

    const saveRes = await client.callTool({
      name: 'ctx_save',
      arguments: { session: 'e2e-1', status: 'ready for review' },
    });
    assert.equal(saveRes.isError, undefined);

    const resumeRes = await client.callTool({
      name: 'ctx_resume',
      arguments: { session: 'e2e-1' },
    });
    assert.equal(resumeRes.isError, undefined);
    const resumed = JSON.parse((resumeRes.content as Array<{ text: string }>)[0].text);
    assert.equal(resumed.status, 'ready for review');
    assert.match(resumed.sections.Done, /Implemented server tools/);

    const listRes = await client.callTool({ name: 'ctx_list', arguments: {} });
    const listed = JSON.parse((listRes.content as Array<{ text: string }>)[0].text);
    assert.equal(listed.count, 1);

    // MCP Resources: context://brief & context://index
    const { resources } = await client.listResources();
    assert.ok(resources.some((r) => r.uri === 'context://brief'));
    assert.ok(resources.some((r) => r.uri === 'context://index'));
    const briefRes = await client.readResource({ uri: 'context://brief' });
    const briefText = (briefRes.contents[0] as { text?: string }).text ?? '';
    assert.match(briefText, /# Context: mcp-test/);

    // Security: reject disallowed binary in ctx_check_record
    const badBinRes = await client.callTool({
      name: 'ctx_check_record',
      arguments: { session: 'e2e-1', executable: 'powershell', args: ['-Command', 'echo hi'] },
    });
    assert.equal(badBinRes.isError, true);
    assert.match((badBinRes.content as Array<{ text: string }>)[0].text, /DISALLOWED_EXECUTABLE/);

    // Security: reject projectDir outside allowedRoot
    const outsideRes = await client.callTool({
      name: 'ctx_list',
      arguments: { projectDir: path.dirname(tempDir) },
    });
    assert.equal(outsideRes.isError, true);
    assert.match((outsideRes.content as Array<{ text: string }>)[0].text, /OUTSIDE_ALLOWED_ROOT/);
  });

  it('spawns compiled dist/index.js over real stdio JSON-RPC cleanly', async () => {
    const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.js');
    const stdioClient = new Client({ name: 'ctx-stdio-smoke', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: { ...process.env, CONTEXT_PROJECT_DIR: tempDir, CONTEXT_ALLOWED_ROOT: tempDir } as Record<string, string>,
    });
    try {
      await stdioClient.connect(transport);
      const { tools } = await stdioClient.listTools();
      assert.ok(tools.some((t) => t.name === 'ctx_resume'));
    } finally {
      await stdioClient.close();
    }
  });
});
