// Interactive brain() CLI dispatcher with Custom External Hooks & Shoelace Playbooks

import { buildHookEnvelope, CustomHookConfig, serializeHookPayload } from './customHooks';
import { detectAutonomousPattern, parseStderr } from './errorParser';
import { buildPlaybookFromStore, serializePlaybook } from './playbooks';
import {
  detectProject,
  getPresetFingerprint,
  ProjectCacheEntry,
  WorkspacePreset,
} from './projectDetect';
import {
  clearStore,
  computeStats,
  extractToolchain,
  forgetError,
  learnFix,
  recallError,
  ShoelaceStore,
} from './shoelace';
import {
  BrainPluginItem,
  LayoutKey,
  resolveActiveSessionBackend,
  TerminalSession,
  ToolCheckItem,
} from './workspace';

export interface TerminalLine {
  id: string;
  tone: 'prompt' | 'info' | 'success' | 'warn' | 'error' | 'muted' | 'accent';
  text: string;
}

export interface DispatcherState {
  activePreset: WorkspacePreset;
  shoelace: ShoelaceStore;
  tools: ToolCheckItem[];
  sessions: TerminalSession[];
  plugins: BrainPluginItem[];
  projectCache: ProjectCacheEntry[];
  hookConfig: CustomHookConfig;
  autonomousThreshold: number;
  lastCommand: string;
  lastExit: number;
  lastStderr: string;
  consecutiveFailures: number;
}

export interface DispatchResult {
  lines: TerminalLine[];
  patch: Partial<DispatcherState>;
}

let lineCounter = 1;
function mkLine(tone: TerminalLine['tone'], text: string): TerminalLine {
  return { id: `tl-${lineCounter++}`, tone, text };
}

export function executeBrainCommand(rawInput: string, state: DispatcherState): DispatchResult {
  const input = rawInput.trim();
  const lines: TerminalLine[] = [mkLine('prompt', `${state.activePreset.cwd} ❯ ${input}`)];
  const patch: Partial<DispatcherState> = {};

  if (!input) {
    return { lines: [], patch };
  }

  const tokens = input.split(/\s+/);
  const head = tokens[0];

  const detected = detectProject(
    state.activePreset.files,
    state.activePreset.manifestContent,
    state.activePreset.gitRepo
  );
  const fp = getPresetFingerprint(state.activePreset);
  const threshold = Math.max(2, state.autonomousThreshold || 3);

  const isBrain = head === 'brain';
  if (!isBrain) {
    if (
      input === 'fail' ||
      input.startsWith('cargo build') ||
      input.startsWith('npm run dev') ||
      input.startsWith('./install.sh')
    ) {
      const nextFails = state.consecutiveFailures + 1;
      const stderr = state.activePreset.sampleStderr;
      const exitCode = state.activePreset.sampleExitCode || 1;
      patch.lastCommand = input;
      patch.lastExit = exitCode;
      patch.lastStderr = stderr;
      patch.consecutiveFailures = nextFails;

      lines.push(mkLine('error', stderr));
      lines.push(
        mkLine('muted', `precmd captured stderr (exit ${exitCode}, consecutive failures: ${nextFails}/${threshold})`)
      );

      if (nextFails >= threshold) {
        const tc = extractToolchain(input, state.activePreset.files);
        const recall = recallError(state.shoelace, stderr, {
          projectFingerprint: fp,
          toolchain: tc,
        });
        if (recall.matches.length > 0) {
          const top = recall.matches[0];
          lines.push(
            mkLine(
              'accent',
              `SHOELACE Repeating error — known fix available (${top.confidence.total}% confidence · ${top.fix.riskLevel} risk)`
            )
          );
          lines.push(mkLine('success', `  → ${top.fix.fixText}`));
          lines.push(mkLine('muted', `  Run: brain fix  or  brain why`));
        } else {
          const auto = detectAutonomousPattern(stderr, nextFails, exitCode, detected.type);
          if (auto) {
            lines.push(mkLine('warn', `AUTONOMOUS SUGGESTION: ${auto.title}`));
            lines.push(mkLine('success', `  → ${auto.suggestedCommand}`));
          }
        }
      }
      return { lines, patch };
    }

    if (input === 'clear') {
      return { lines: [], patch };
    }

    patch.lastCommand = input;
    patch.lastExit = 0;
    patch.consecutiveFailures = 0;
    lines.push(mkLine('success', `Command completed (exit 0): ${input}`));
    return { lines, patch };
  }

  const sub = tokens[1] ?? 'auto';
  const args = tokens.slice(2);

  switch (sub) {
    case 'auto':
    case 'project': {
      lines.push(
        mkLine(
          'accent',
          `BRAIN · ${detected.type === 'global' ? 'GLOBAL MODE' : `PROJECT MODE (${detected.label})`}`
        )
      );
      if (state.activePreset.gitRepo) {
        lines.push(
          mkLine(
            'muted',
            `Git: ${state.activePreset.gitBranch}${state.activePreset.gitDirty > 0 ? ` ±${state.activePreset.gitDirty}` : ' (clean)'}`
          )
        );
      }
      if (detected.type === 'global') {
        lines.push(mkLine('info', '  1  brain session          — manage zellij/tmux sessions'));
        lines.push(mkLine('info', '  2  brain shoelace stats   — debugging memory analytics'));
        lines.push(mkLine('info', '  3  brain doctor           — system & tool fallback check'));
        lines.push(mkLine('info', '  4  brain hook             — dispatch context to custom hook'));
      } else {
        if (detected.run) lines.push(mkLine('success', `  r  run      ${detected.run}`));
        if (detected.test) lines.push(mkLine('success', `  t  test     ${detected.test}`));
        if (detected.build) lines.push(mkLine('success', `  b  build    ${detected.build}`));
        lines.push(mkLine('info', '  g  git      lazygit / git'));
        lines.push(
          mkLine(
            'info',
            `  k  hook     ${state.hookConfig.enabled && state.hookConfig.command ? state.hookConfig.command : 'disabled'}`
          )
        );
        lines.push(mkLine('info', '  x  fix      parse last error + Shoelace recall'));
      }
      const alreadyCached = state.projectCache.some((c) => c.cwd === state.activePreset.cwd);
      if (!alreadyCached && detected.type !== 'global') {
        patch.projectCache = [
          {
            cwd: state.activePreset.cwd,
            type: detected.type,
            subtype: detected.subtype,
            run: detected.run,
            test: detected.test,
            build: detected.build,
            cachedAt: new Date().toISOString(),
          },
          ...state.projectCache,
        ];
      }
      return { lines, patch };
    }

    case 'fix': {
      const stderr = state.lastStderr || state.activePreset.sampleStderr;
      const exitCode = state.lastStderr ? state.lastExit : state.activePreset.sampleExitCode;
      lines.push(mkLine('accent', `BRAIN ERROR ANALYSIS · exit ${exitCode}`));
      const findings = parseStderr(stderr, exitCode);
      for (const f of findings) {
        lines.push(mkLine('error', `  ${f.summary}`));
        if (f.file) lines.push(mkLine('muted', `  File: ${f.file}${f.line ? `:${f.line}` : ''}`));
        lines.push(mkLine('info', `  ${f.detail}`));
      }
      const tc = extractToolchain(state.lastCommand || state.activePreset.sampleCommand, state.activePreset.files);
      const recall = recallError(state.shoelace, stderr, {
        projectFingerprint: fp,
        toolchain: tc,
      });
      if (recall.matches.length > 0) {
        const top = recall.matches[0];
        lines.push(
          mkLine('accent', `Found familiar issue (${top.matchType} match · ${top.confidence.total}% confidence)`)
        );
        lines.push(mkLine('success', `  → ${top.fix.fixText}`));
        lines.push(
          mkLine(
            'muted',
            `  Risk: ${top.fix.riskLevel} · Success rate: ${top.successRatePct}% (${top.fix.successCount}/${top.fix.successCount + top.fix.failureCount})`
          )
        );
      } else {
        lines.push(mkLine('warn', 'No historical fix found in Shoelace. Run: brain shoelace learn <fix>'));
      }
      return { lines, patch };
    }

    case 'why': {
      const stderr = state.lastStderr || state.activePreset.sampleStderr;
      const tc = extractToolchain(state.lastCommand || state.activePreset.sampleCommand, state.activePreset.files);
      const recall = recallError(state.shoelace, stderr, {
        projectFingerprint: fp,
        toolchain: tc,
      });
      lines.push(mkLine('accent', 'SHOELACE ANALYSIS'));
      if (recall.matches.length === 0) {
        lines.push(mkLine('warn', 'No historical fix matched.'));
        lines.push(mkLine('muted', `Exact signature: ${recall.signatureExact.slice(0, 16)}...`));
        lines.push(mkLine('muted', `Fuzzy signature: ${recall.signatureFuzzy.slice(0, 16)}...`));
      } else {
        const top = recall.matches[0];
        lines.push(mkLine('success', `Matched fix #${top.fix.id} · Confidence ${top.confidence.total}%`));
        for (const r of top.reasons) {
          lines.push(mkLine('info', `  ✓ ${r}`));
        }
        lines.push(
          mkLine(
            'muted',
            `  Breakdown: success=${top.confidence.successRate}/40, recency=${top.confidence.recency}/20, sim=${top.confidence.similarity}/20, proj=${top.confidence.projectMatch}/10, tool=${top.confidence.toolchainMatch}/10`
          )
        );
      }
      return { lines, patch };
    }

    case 'shoelace': {
      const action = args[0] ?? 'stats';
      if (action === 'stats' || action === 'status') {
        const stats = computeStats(state.shoelace);
        lines.push(mkLine('accent', 'SHOELACE STATS'));
        lines.push(mkLine('info', `  Unique errors:      ${stats.uniqueErrors}`));
        lines.push(mkLine('info', `  Saved fixes:        ${stats.savedFixes}`));
        lines.push(mkLine('info', `  Total occurrences:  ${stats.totalOccurrences}`));
        lines.push(
          mkLine(
            'success',
            `  Overall rate:       ${stats.overallSuccessRate}% (${stats.fixSuccesses}/${stats.fixSuccesses + stats.fixFailures})`
          )
        );
        lines.push(
          mkLine(
            'muted',
            `  Sessions resolved:  ${stats.sessionsResolved} · abandoned: ${stats.sessionsAbandoned}`
          )
        );
        return { lines, patch };
      }
      if (action === 'list' || action === 'ls') {
        lines.push(mkLine('accent', 'SHOELACE MEMORY'));
        if (state.shoelace.errors.length === 0) {
          lines.push(mkLine('muted', '  No errors recorded yet.'));
        } else {
          state.shoelace.errors.slice(0, 10).forEach((e) => {
            const fix = state.shoelace.fixes.find((f) => f.errorId === e.id);
            const snippet = e.errorText.replace(/\n/g, ' ').slice(0, 52);
            lines.push(
              mkLine(
                'info',
                `  #${String(e.id).padEnd(3)} ${String(e.seenCount + 'x').padEnd(5)} ${(fix?.riskLevel ?? '-').padEnd(8)} ${snippet}`
              )
            );
          });
        }
        return { lines, patch };
      }
      if (action === 'export') {
        const fmt = args[1] === 'yaml' ? 'yaml' : 'json';
        const playbook = buildPlaybookFromStore(state.shoelace, `${state.activePreset.name}-playbook`);
        const serialized = serializePlaybook(playbook, fmt);
        lines.push(mkLine('accent', `SHOELACE EXPORT (${fmt.toUpperCase()} · ${playbook.entries.length} entries)`));
        lines.push(mkLine('muted', serialized.slice(0, 700) + (serialized.length > 700 ? '\n... (open Shoelace & Playbooks to copy full file)' : '')));
        return { lines, patch };
      }
      if (action === 'learn') {
        const fixText = args.slice(1).join(' ').trim();
        if (!fixText) {
          lines.push(mkLine('warn', 'Usage: brain shoelace learn <fix command>'));
          return { lines, patch };
        }
        const stderr = state.lastStderr || state.activePreset.sampleStderr;
        const learned = learnFix(state.shoelace, {
          errorText: stderr,
          fixText,
          command: state.lastCommand || state.activePreset.sampleCommand,
          exitCode: state.lastExit || state.activePreset.sampleExitCode,
          cwd: state.activePreset.cwd,
          projectFingerprint: fp,
          projectFiles: state.activePreset.files,
        });
        patch.shoelace = learned.store;
        lines.push(mkLine('success', `Saved fix #${learned.fixId} to Shoelace (risk: ${learned.riskLevel})`));
        return { lines, patch };
      }
      if (action === 'forget' || action === 'rm') {
        const idNum = Number(args[1]);
        if (!args[1] || !Number.isInteger(idNum) || idNum <= 0) {
          lines.push(mkLine('error', 'Invalid ID: must be a positive integer. Usage: brain shoelace forget <id>'));
          return { lines, patch };
        }
        const exists = state.shoelace.errors.some((e) => e.id === idNum);
        if (!exists) {
          lines.push(mkLine('warn', `Error record #${idNum} not found.`));
          return { lines, patch };
        }
        patch.shoelace = forgetError(state.shoelace, idNum);
        lines.push(mkLine('success', `Removed error #${idNum} and linked fixes from Shoelace.`));
        return { lines, patch };
      }
      if (action === 'clear') {
        patch.shoelace = clearStore();
        lines.push(mkLine('warn', 'Cleared all Shoelace memory records.'));
        return { lines, patch };
      }
      lines.push(
        mkLine('warn', 'Usage: brain shoelace [stats|list|export [json|yaml]|learn <fix>|forget <id>|clear]')
      );
      return { lines, patch };
    }

    case 'hook': {
      const note = args.join(' ').trim();
      if (!state.hookConfig.enabled || !state.hookConfig.command.trim()) {
        lines.push(mkLine('warn', 'Custom external hook is disabled. Configure BRAIN_HOOK_CMD in Project & Hooks.'));
        return { lines, patch };
      }
      const envelope = buildHookEnvelope({
        project: detected,
        cwd: state.activePreset.cwd,
        gitRepo: state.activePreset.gitRepo,
        gitBranch: state.activePreset.gitBranch,
        gitDirty: state.activePreset.gitDirty,
        recentCommits: state.activePreset.recentCommits,
        lastCommand: state.lastCommand || state.activePreset.sampleCommand,
        lastExit: state.lastStderr ? state.lastExit : state.activePreset.sampleExitCode,
        files: state.activePreset.files,
        stderr: state.lastStderr || state.activePreset.sampleStderr,
        note: note || undefined,
        includeStderr: state.hookConfig.passStderr,
      });
      const payload = serializeHookPayload(envelope, state.hookConfig.payloadFormat);
      lines.push(
        mkLine(
          'accent',
          `CUSTOM HOOK · piping ${state.hookConfig.payloadFormat.toUpperCase()} context -> ${state.hookConfig.command}`
        )
      );
      lines.push(mkLine('muted', payload));
      lines.push(mkLine('success', `Hook dispatched (timeout ${state.hookConfig.timeoutSec}s, exit 0)`));
      return { lines, patch };
    }

    case 'ai': {
      lines.push(
        mkLine('warn', 'Built-in AI routing has been removed in favor of deterministic Shoelace recall + custom hooks.')
      );
      lines.push(mkLine('muted', 'Use: brain hook [note]  or configure BRAIN_HOOK_CMD in Project & Hooks.'));
      return { lines, patch };
    }

    case 'doctor': {
      const availCount = state.tools.filter((t) => t.available).length;
      const stats = computeStats(state.shoelace);
      lines.push(mkLine('accent', 'BRAIN — System Check'));
      lines.push(mkLine('info', '  Runtime:   Linux x86_64 · Zsh 5.9 (offline deterministic engine)'));
      lines.push(mkLine('info', `  Tools:     ${availCount}/${state.tools.length} available (fallback chains verified)`));
      lines.push(
        mkLine(
          'info',
          `  Hook:      ${state.hookConfig.enabled && state.hookConfig.command ? `${state.hookConfig.command} (${state.hookConfig.payloadFormat})` : 'disabled'}`
        )
      );
      lines.push(mkLine('info', `  Cache:     ${state.projectCache.length} project(s) cached`));
      lines.push(
        mkLine(
          'success',
          `  Shoelace:  ${stats.uniqueErrors} errors, ${stats.savedFixes} fixes, ${stats.sessionsResolved} sessions resolved`
        )
      );
      return { lines, patch };
    }

    case 'session': {
      const action = args[0] ?? 'list';
      const backend = resolveActiveSessionBackend(state.tools);
      if (action === 'list') {
        lines.push(mkLine('accent', `SESSIONS (${backend})`));
        if (state.sessions.length === 0) {
          lines.push(
            mkLine('muted', '  No active sessions. Create one with: brain session new <name> [dev|ops|research]')
          );
        } else {
          state.sessions.forEach((s) => {
            lines.push(
              mkLine(
                s.attached ? 'success' : 'info',
                `  ${s.name.padEnd(16)} layout=${s.layout.padEnd(9)} ${s.attached ? '[attached]' : '[detached]'}  ${s.cwd}`
              )
            );
          });
        }
        return { lines, patch };
      }
      if (action === 'new') {
        const name = args[1] || 'main';
        const rawLayout = args[2] as LayoutKey | undefined;
        const layout: LayoutKey = rawLayout === 'ops' || rawLayout === 'research' ? rawLayout : 'dev';
        const created: TerminalSession = {
          id: `sess-${Date.now()}`,
          name,
          backend,
          layout,
          cwd: state.activePreset.cwd,
          attached: true,
          createdAt: new Date().toISOString(),
        };
        patch.sessions = [created, ...state.sessions.map((s) => ({ ...s, attached: false }))];
        lines.push(mkLine('success', `Created and attached ${backend} session "${name}" with ${layout}.kdl layout.`));
        return { lines, patch };
      }
      if (action === 'kill') {
        const name = args[1];
        if (!name) {
          lines.push(mkLine('warn', 'Usage: brain session kill <name>'));
          return { lines, patch };
        }
        const exists = state.sessions.some((s) => s.name === name);
        if (!exists) {
          lines.push(mkLine('error', `Session "${name}" not found.`));
          return { lines, patch };
        }
        patch.sessions = state.sessions.filter((s) => s.name !== name);
        lines.push(mkLine('success', `Killed session: ${name}`));
        return { lines, patch };
      }
      lines.push(mkLine('warn', 'Usage: brain session [list|new <name> [dev|ops|research]|kill <name>]'));
      return { lines, patch };
    }

    case 'git': {
      if (!state.activePreset.gitRepo) {
        lines.push(mkLine('warn', 'Current workspace is not a Git repository.'));
        return { lines, patch };
      }
      lines.push(
        mkLine(
          'accent',
          `GIT · ${state.activePreset.gitBranch}${state.activePreset.gitDirty > 0 ? ` ±${state.activePreset.gitDirty}` : ''}`
        )
      );
      state.activePreset.recentCommits.forEach((c) => lines.push(mkLine('info', `  * ${c}`)));
      return { lines, patch };
    }

    case 'cache': {
      patch.projectCache = [];
      lines.push(mkLine('success', 'Project detection cache cleared.'));
      return { lines, patch };
    }

    case 'plugin': {
      const action = args[0] ?? 'list';
      if (action === 'list') {
        lines.push(mkLine('accent', 'PLUGINS (~/.config/brain/plugins/)'));
        state.plugins.forEach((p) => {
          lines.push(mkLine(p.loaded ? 'success' : 'muted', `  ${p.loaded ? '✓' : '○'} ${p.name} — ${p.description}`));
        });
        return { lines, patch };
      }
      if (action === 'load') {
        const name = args[1];
        if (!name) {
          lines.push(mkLine('warn', 'Usage: brain plugin load <name>'));
          return { lines, patch };
        }
        const found = state.plugins.find((p) => p.name === name);
        if (!found) {
          lines.push(mkLine('error', `Plugin not found: ${name}`));
          return { lines, patch };
        }
        patch.plugins = state.plugins.map((p) => (p.name === name ? { ...p, loaded: true } : p));
        lines.push(mkLine('success', `Loaded plugin: ${name}`));
        return { lines, patch };
      }
      lines.push(mkLine('warn', 'Usage: brain plugin [list|load <name>]'));
      return { lines, patch };
    }

    case 'run':
    case 'test':
    case 'build': {
      const targetCmd = detected[sub];
      if (!targetCmd) {
        lines.push(mkLine('warn', `No ${sub} command defined for ${detected.label}.`));
      } else {
        patch.lastCommand = targetCmd;
        patch.lastExit = 0;
        patch.consecutiveFailures = 0;
        lines.push(mkLine('accent', `Running: ${targetCmd}`));
        lines.push(mkLine('success', `Completed ${targetCmd} (exit 0)`));
      }
      return { lines, patch };
    }

    case 'help':
    case '--help':
    case '-h': {
      lines.push(mkLine('accent', 'BRAIN — Deterministic Debugging Memory & Project OS'));
      lines.push(mkLine('info', '  brain                       Auto-detect project or global mode'));
      lines.push(mkLine('info', '  brain fix                   Parse last stderr + recall Shoelace fixes'));
      lines.push(mkLine('info', '  brain why                   Explain Shoelace confidence score breakdown'));
      lines.push(mkLine('info', '  brain shoelace stats        Memory statistics & ecosystem metrics'));
      lines.push(mkLine('info', '  brain shoelace list         Browse saved error records'));
      lines.push(mkLine('info', '  brain shoelace export yaml  Export portable Shoelace playbook (json|yaml)'));
      lines.push(mkLine('info', '  brain shoelace learn <fix>  Save a new fix for the last error'));
      lines.push(mkLine('info', '  brain hook [note]           Pipe structured context to BRAIN_HOOK_CMD'));
      lines.push(mkLine('info', '  brain session [cmd]         Manage zellij/tmux sessions (list/new/kill)'));
      lines.push(mkLine('info', '  brain doctor                Check tools, custom hook, cache, and Shoelace'));
      lines.push(mkLine('info', '  brain plugin [cmd]          List or load plugins'));
      lines.push(mkLine('info', '  brain cache                 Clear persistent project cache'));
      lines.push(mkLine('muted', `  Tip: run "fail" ${threshold}x to trigger proactive Shoelace alerts.`));
      return { lines, patch };
    }

    default: {
      lines.push(mkLine('error', `brain: unknown command '${sub}'`));
      lines.push(mkLine('muted', 'Try: brain help'));
      return { lines, patch };
    }
  }
}
