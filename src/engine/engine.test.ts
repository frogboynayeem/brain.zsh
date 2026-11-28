import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from './sha256';
import { detectAutonomousPattern, parseStderr } from './errorParser';
import {
  calculateConfidence,
  classifyRisk,
  computeStats,
  createSeedShoelaceStore,
  forgetError,
  learnFix,
  normalizeExact,
  normalizeFuzzy,
  recallError,
  recordFixApplication,
} from './shoelace';
import { detectProject, getPresetFingerprint, WORKSPACE_PRESETS } from './projectDetect';
import { DispatcherState, executeBrainCommand } from './dispatcher';
import { createInitialPlugins, createInitialSessions, createInitialTools } from './workspace';
import {
  applyPlaybookImport,
  buildPlaybookFromStore,
  parsePlaybookText,
  previewPlaybookImport,
  serializePlaybook,
} from './playbooks';
import { auditFixCommand, compareNormalizationTraces, tokenizeSafeArgv } from './auditor';
import {
  buildHookEnvelope,
  createDefaultHookConfig,
  generateDotfilesConfig,
  serializeHookPayload,
} from './customHooks';

test('sha256Hex produces standard NIST vector digest', () => {
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.equal(
    sha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
});

test('parseStderr extracts Rust, Node, Python, Go, and Shell errors accurately', () => {
  const rust = parseStderr(
    'error[E0308]: mismatched types\n  --> src/router.rs:42:18\nexpected u16',
    101
  );
  assert.equal(rust[0].ecosystem, 'rust');
  assert.equal(rust[0].file, 'src/router.rs');
  assert.equal(rust[0].line, 42);

  const py = parseStderr(
    'Traceback:\n  File "/app/main.py", line 19, in <module>\nModuleNotFoundError: No module named uvicorn',
    1
  );
  assert.equal(py[0].ecosystem, 'python');
  assert.equal(py[0].file, '/app/main.py');

  const shell = parseStderr('zsh: zellij: command not found', 127);
  assert.equal(shell[0].ecosystem, 'shell');

  const go = parseStderr('./cmd/server.go:88:12: undefined: cfg', 2);
  assert.equal(go[0].ecosystem, 'go');
});

test('detectAutonomousPattern triggers only at >= 3 consecutive failures', () => {
  assert.equal(detectAutonomousPattern('EADDRINUSE port 3000', 2, 1, 'node'), null);
  const hit = detectAutonomousPattern('EADDRINUSE port 3000', 3, 1, 'node');
  assert.ok(hit);
  assert.equal(hit.pattern, 'port_in_use');
});

test('Shoelace normalizeExact and compareNormalizationTraces detect exact collisions', () => {
  const errA =
    '\u001b[31mError\u001b[0m in /home/alice/app/src/main.rs:14:8 uuid 550e8400-e29b-41d4-a716-446655440000 ip 192.168.1.10';
  const errB =
    'Error in /home/bob/work/src/main.rs:99:2 uuid 123e4567-e89b-12d3-a456-426614174000 ip 10.0.0.5';

  assert.equal(normalizeExact(errA), normalizeExact(errB));
  assert.ok(normalizeFuzzy(errA).includes('<UUID>'));

  const diff = compareNormalizationTraces(errA, errB);
  assert.equal(diff.verdict, 'exact_collision');
  assert.equal(diff.sigExactA, diff.sigExactB);
  assert.ok(diff.hitsA.some((h) => h.rule === 'UUID'));
  assert.ok(diff.hitsA.some((h) => h.rule === 'IP Address'));
});

test('classifyRisk and auditFixCommand detect safe, caution, high-risk, and shell hazards', () => {
  assert.equal(classifyRisk('cargo build --release'), 'safe');
  assert.equal(classifyRisk('cargo check --message-format=short && cargo clippy --fix'), 'safe');
  assert.equal(classifyRisk('rm -rf node_modules'), 'safe');
  assert.equal(classifyRisk('rm -rf /var/lib/data'), 'high');
  assert.equal(classifyRisk('git reset --hard origin/main'), 'high');
  assert.equal(classifyRisk('sudo systemctl restart nginx'), 'caution');

  const tokens = tokenizeSafeArgv('cargo test -- "integration suite" --nocapture');
  assert.deepEqual(tokens, ['cargo', 'test', '--', 'integration suite', '--nocapture']);

  const audit = auditFixCommand('echo $(rm -rf /etc) && sudo apt install curl');
  assert.equal(audit.hasShellExpansionHazard, true);
  assert.equal(audit.riskLevel, 'high');
  assert.ok(audit.rules.some((r) => r.code === 'CMD_SUBST'));
});

test('Shoelace learn, recall, confidence scoring, apply, and forget lifecycle', () => {
  let store = createSeedShoelaceStore();
  const initialCount = store.errors.length;

  const learned = learnFix(store, {
    errorText: 'error: could not compile `metrics` due to missing libssl.so.3 at /home/alice/proj/src/lib.rs:12:4',
    fixText: 'sudo apt install libssl-dev',
    command: 'cargo build',
    exitCode: 101,
    cwd: '/home/alice/proj',
    projectFingerprint: 'fp-metrics',
    projectFiles: ['Cargo.toml'],
    nowIso: '2026-11-28T10:00:00Z',
  });

  assert.equal(learned.riskLevel, 'caution');
  store = learned.store;

  const recall = recallError(
    store,
    'error: could not compile `metrics` due to missing libssl.so.3 at /home/bob/proj/src/lib.rs:88:9',
    {
      projectFingerprint: 'fp-metrics',
      toolchain: 'rust',
      nowMs: Date.parse('2026-11-28T11:00:00Z'),
    }
  );
  assert.equal(recall.matches.length, 1);
  assert.equal(recall.matches[0].matchType, 'exact');

  const breakdown = calculateConfidence(
    recall.matches[0].fix,
    recall.matches[0].error,
    'exact',
    'fp-metrics',
    'rust',
    Date.parse('2026-11-28T11:00:00Z')
  );
  assert.equal(breakdown.similarity, 20);
  assert.equal(breakdown.projectMatch, 10);

  store = recordFixApplication(store, learned.fixId, true, '2026-11-28T11:30:00Z');
  assert.equal(store.fixes.find((f) => f.id === learned.fixId)?.successCount, 2);

  store = forgetError(store, learned.errorId);
  assert.equal(store.errors.length, initialCount);
  assert.equal(computeStats(store).uniqueErrors, initialCount);
});

test('Portable Playbooks round-trip JSON and YAML, reject malformed text, and merge cleanly', () => {
  const store = createSeedShoelaceStore();
  const playbook = buildPlaybookFromStore(store, 'platform-pack');

  const jsonText = serializePlaybook(playbook, 'json');
  const parsedJson = parsePlaybookText(jsonText);
  assert.equal(parsedJson.error, undefined);
  assert.equal(parsedJson.playbook?.entries.length, playbook.entries.length);

  const yamlText = serializePlaybook(playbook, 'yaml');
  const parsedYaml = parsePlaybookText(yamlText);
  assert.equal(parsedYaml.error, undefined);
  assert.equal(parsedYaml.playbook?.entries.length, playbook.entries.length);

  const bad = parsePlaybookText('{invalid json');
  assert.ok(bad.error);

  // Import a playbook with 1 existing signature and 1 brand-new entry
  const customYaml = `version: "1.0"
name: "ci-pack"
entries:
  - commandType: "docker"
    command: "docker compose up"
    exitCode: 1
    errorSample: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock"
    fixText: "sudo systemctl start docker"
    successCount: 4
    failureCount: 0`;

  const parsedCustom = parsePlaybookText(customYaml);
  assert.ok(parsedCustom.playbook);
  const preview = previewPlaybookImport(store, parsedCustom.playbook);
  assert.equal(preview.newEntries.length, 1);
  assert.equal(preview.mergedEntries.length, 0);

  const mergedStore = applyPlaybookImport(store, parsedCustom.playbook, 'merge');
  assert.equal(mergedStore.errors.length, store.errors.length + 1);
});

test('Custom hook payloads, dotfiles generator, and brain hook CLI command work without AI', () => {
  const preset = WORKSPACE_PRESETS[0];
  const detected = detectProject(preset.files, preset.manifestContent, preset.gitRepo);
  const hookCfg = createDefaultHookConfig();
  const env = buildHookEnvelope({
    project: detected,
    cwd: preset.cwd,
    gitRepo: true,
    gitBranch: preset.gitBranch,
    gitDirty: preset.gitDirty,
    recentCommits: preset.recentCommits,
    lastCommand: preset.sampleCommand,
    lastExit: preset.sampleExitCode,
    files: preset.files,
    stderr: preset.sampleStderr,
    includeStderr: true,
  });
  const jsonPayload = serializeHookPayload(env, 'json');
  assert.match(jsonPayload, /"project": "rust:binary"/);

  const dotfiles = generateDotfilesConfig({
    installDir: '~/.config/terminal-os',
    cacheFile: '~/.cache/brain/projects',
    shoelaceDb: '~/.local/share/brain/shoelace.db',
    autonomousThreshold: 3,
    defaultLayout: 'dev',
    hook: hookCfg,
    enabledPlugins: ['docker-prune-guard'],
  });
  assert.match(dotfiles.zshrcSnippet, /BRAIN_HOOK_CMD=/);
  assert.match(dotfiles.configZsh, /brain plugin load docker-prune-guard/);

  let state: DispatcherState = {
    activePreset: preset,
    shoelace: createSeedShoelaceStore(),
    tools: createInitialTools(),
    sessions: createInitialSessions(),
    plugins: createInitialPlugins(),
    projectCache: [],
    hookConfig: hookCfg,
    autonomousThreshold: 3,
    lastCommand: preset.sampleCommand,
    lastExit: preset.sampleExitCode,
    lastStderr: preset.sampleStderr,
    consecutiveFailures: 2,
  };

  const hookRes = executeBrainCommand('brain hook investigate build', state);
  assert.ok(hookRes.lines.some((l) => l.text.includes('CUSTOM HOOK')));

  const exportRes = executeBrainCommand('brain shoelace export yaml', state);
  assert.ok(exportRes.lines.some((l) => l.text.includes('SHOELACE EXPORT (YAML')));

  const failRes = executeBrainCommand('fail', state);
  assert.equal(failRes.patch.consecutiveFailures, 3);
  assert.ok(failRes.lines.some((l) => l.text.includes('SHOELACE Repeating error')));
  assert.ok(getPresetFingerprint(preset).length > 0);
});
