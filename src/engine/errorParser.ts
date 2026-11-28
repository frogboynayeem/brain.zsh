// Port of brain.zsh _brain_parse_error & _brain_auto_suggest_fix

export type ErrorEcosystem = 'rust' | 'js_ts' | 'python' | 'go' | 'shell' | 'unknown';

export interface ParsedErrorFinding {
  ecosystem: ErrorEcosystem;
  summary: string;
  file?: string;
  line?: number;
  column?: number;
  detail: string;
  hint?: string;
}

export type AutonomousPattern = 'missing_dependency' | 'permission' | 'port_in_use' | null;

export interface AutonomousSuggestion {
  pattern: Exclude<AutonomousPattern, null>;
  title: string;
  suggestedCommand: string;
  reason: string;
}

export function parseStderr(stderr: string, exitCode = 1): ParsedErrorFinding[] {
  const findings: ParsedErrorFinding[] = [];
  const lines = stderr.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Rust: error[E0308]: mismatched types  followed by  --> src/main.rs:42:10
    const rustMatch = line.match(/error\[(E\d+)\]:\s*(.*)/);
    if (rustMatch) {
      const code = rustMatch[1];
      const msg = rustMatch[2];
      const nextLine = lines[i + 1] ?? '';
      const locMatch = nextLine.match(/-->\s*([^:]+):(\d+):(\d+)/);
      if (locMatch) {
        findings.push({
          ecosystem: 'rust',
          summary: `Rust ${code} at line ${locMatch[2]}:${locMatch[3]}`,
          file: locMatch[1].trim(),
          line: Number(locMatch[2]),
          column: Number(locMatch[3]),
          detail: msg,
          hint: 'Inspect type annotations or borrow scopes at the reported span.',
        });
        i++;
        continue;
      }
      findings.push({
        ecosystem: 'rust',
        summary: `Rust compiler error ${code}`,
        detail: msg,
      });
      continue;
    }

    // Node/JS/TS stack frame: at Object.<anonymous> (/path/app.ts:18:5) or at fn (file:line:col)
    const nodeMatch = line.match(/at\s+(?:Object\.<anonymous>|[\w$.<>]+)\s+\(([^:()]+):(\d+):(\d+)\)/);
    if (nodeMatch) {
      findings.push({
        ecosystem: 'js_ts',
        summary: `JS/TS runtime error at ${nodeMatch[1]}:${nodeMatch[2]}`,
        file: nodeMatch[1].trim(),
        line: Number(nodeMatch[2]),
        column: Number(nodeMatch[3]),
        detail: line.trim(),
      });
      continue;
    }

    // Python: File "app/main.py", line 47
    const pyMatch = line.match(/File\s+"([^"]+)",\s+line\s+(\d+)/);
    if (pyMatch) {
      const nextDetail = lines[i + 1]?.trim() || line.trim();
      findings.push({
        ecosystem: 'python',
        summary: `Python traceback at ${pyMatch[1]}:${pyMatch[2]}`,
        file: pyMatch[1],
        line: Number(pyMatch[2]),
        detail: nextDetail,
      });
      continue;
    }

    // Go: ./cmd/server.go:88:12: undefined: cfg
    const goMatch = line.match(/([^:\s]+\.go):(\d+):(\d+):\s*(.*)/);
    if (goMatch) {
      findings.push({
        ecosystem: 'go',
        summary: `Go compiler error at ${goMatch[1]}:${goMatch[2]}`,
        file: goMatch[1],
        line: Number(goMatch[2]),
        column: Number(goMatch[3]),
        detail: goMatch[4],
      });
      continue;
    }

    // Shell: command not found
    const cmdNotFound = line.match(/([^:]+):\s*command\s+not\s+found/i);
    if (cmdNotFound) {
      const missing = cmdNotFound[1].trim().split(/\s+/).pop() ?? cmdNotFound[1].trim();
      findings.push({
        ecosystem: 'shell',
        summary: `Shell: command not found — ${missing}`,
        detail: line.trim(),
        hint: 'Install the binary or verify PATH and spelling.',
      });
      continue;
    }

    // Shell: permission denied
    if (/permission\s+denied/i.test(line)) {
      findings.push({
        ecosystem: 'shell',
        summary: 'Permission denied',
        detail: line.trim(),
        hint: 'Run chmod +x <file> or inspect directory ownership.',
      });
      continue;
    }

    // Shell: syntax error
    if (/syntax\s+error/i.test(line)) {
      findings.push({
        ecosystem: 'shell',
        summary: 'Shell syntax error',
        detail: line.trim(),
        hint: 'Check unclosed quotes, braces, or brackets.',
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      ecosystem: 'unknown',
      summary: `Unclassified error (exit ${exitCode})`,
      detail: stderr.trim().split(/\r?\n/)[0] || 'No stderr output captured.',
    });
  }

  return findings;
}

export function detectAutonomousPattern(
  stderr: string,
  consecutiveFailures: number,
  exitCode: number,
  projectType?: string
): AutonomousSuggestion | null {
  if (consecutiveFailures < 3 || exitCode === 0) {
    return null;
  }

  if (/not found|No such file|Cannot find module|ModuleNotFoundError/i.test(stderr)) {
    const cmd =
      projectType === 'rust'
        ? 'cargo build'
        : projectType === 'python'
          ? 'pip install -r requirements.txt'
          : 'npm install';
    return {
      pattern: 'missing_dependency',
      title: 'Persistent missing dependency detected',
      suggestedCommand: cmd,
      reason: `Exit code ${exitCode} repeated ${consecutiveFailures} consecutive times.`,
    };
  }

  if (/permission denied/i.test(stderr)) {
    return {
      pattern: 'permission',
      title: 'Persistent permission failure detected',
      suggestedCommand: 'chmod +x ./script.sh',
      reason: `Exit code ${exitCode} repeated ${consecutiveFailures} consecutive times.`,
    };
  }

  if (/port.*in use|EADDRINUSE|address already in use/i.test(stderr)) {
    const portMatch = stderr.match(/(?:port\s+|:)(\d{2,5})/i);
    const port = portMatch ? portMatch[1] : '3000';
    return {
      pattern: 'port_in_use',
      title: `Port ${port} conflict detected`,
      suggestedCommand: `lsof -i :${port}`,
      reason: `Exit code ${exitCode} repeated ${consecutiveFailures} consecutive times.`,
    };
  }

  return null;
}
