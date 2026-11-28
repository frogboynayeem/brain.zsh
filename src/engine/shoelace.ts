// Port of Shoelace v2 — Persistent Debugging Memory Engine from brain.zsh

import { sha256Hex } from './sha256';

export type RiskLevel = 'safe' | 'caution' | 'high';
export type MatchType = 'exact' | 'fuzzy';
export type SessionState = 'failure' | 'fix_attempted' | 'resolved' | 'abandoned';

export interface ShoelaceErrorRecord {
  id: number;
  signature: string;
  signatureFuzzy: string;
  errorText: string;
  errorNormalized: string;
  exitCode: number;
  command: string;
  commandType: string;
  cwd: string;
  projectFingerprint: string;
  seenCount: number;
  firstSeen: string;
  lastSeen: string;
}

export interface ShoelaceFixRecord {
  id: number;
  errorId: number;
  fixText: string;
  fixCommand: string;
  riskLevel: RiskLevel;
  successCount: number;
  failureCount: number;
  lastSuccess: string | null;
  lastFailure: string | null;
  createdAt: string;
}

export interface ShoelaceSession {
  id: number;
  errorId: number | null;
  sessionId: string;
  state: SessionState;
  failureCommand: string;
  fixCommand: string | null;
  attemptCount: number;
  startedAt: string;
  resolvedAt: string | null;
}

export interface ShoelaceStore {
  nextErrorId: number;
  nextFixId: number;
  nextSessionId: number;
  errors: ShoelaceErrorRecord[];
  fixes: ShoelaceFixRecord[];
  sessions: ShoelaceSession[];
}

export interface ConfidenceBreakdown {
  total: number;
  successRate: number;
  recency: number;
  similarity: number;
  projectMatch: number;
  toolchainMatch: number;
}

export interface RecallMatch {
  matchType: MatchType;
  confidence: ConfidenceBreakdown;
  error: ShoelaceErrorRecord;
  fix: ShoelaceFixRecord;
  successRatePct: number;
  reasons: string[];
}

export interface ShoelaceStats {
  uniqueErrors: number;
  savedFixes: number;
  totalOccurrences: number;
  fixSuccesses: number;
  fixFailures: number;
  overallSuccessRate: number;
  sessionsResolved: number;
  sessionsAbandoned: number;
  topEcosystems: Array<{ ecosystem: string; count: number }>;
}

const ANSI_REGEX = /\u001b\[[0-9;?]*[a-zA-Z]|\u001b\][^\u001b]*(\u001b\\|$)|\\033\[[0-9;?]*[a-zA-Z]/g;

export function stripAnsi(raw: string): string {
  return raw.replace(ANSI_REGEX, '');
}

/**
 * Exact normalization matching _brain_shoelace_normalize_exact in brain.zsh
 */
export function normalizeExact(raw: string): string {
  let out = stripAnsi(raw.slice(0, 5000));
  // 1. UUIDs (before hex)
  out = out.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>');
  // 2. Container IDs (64-char hex)
  out = out.replace(/\b[0-9a-f]{64}\b/g, '<CID>');
  // 3. Short hex hashes (7-40 hex chars, avoiding common lowercase words that contain only a-f if pure alpha? Match brain.zsh \b[0-9a-f]{7,40}\b)
  out = out.replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, '<HEX>');
  // 4. IP addresses
  out = out.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '<IP>');
  out = out.replace(/[0-9a-f:]+:[0-9a-f:]+:[0-9a-f:]+/gi, '<IP>');
  // 5. Port numbers
  out = out.replace(/port \d+/gi, 'port <PORT>');
  // 6. Home directories
  out = out.replace(/\/home\/[a-zA-Z0-9._-]+/g, '/home/<USER>');
  out = out.replace(/\/Users\/[a-zA-Z0-9._-]+/g, '/Users/<USER>');
  // 7. Temp directories
  out = out.replace(/\/tmp\/[a-zA-Z0-9._-]+/g, '/tmp/<TMP>');
  out = out.replace(/\/var\/tmp\/[a-zA-Z0-9._-]+/g, '/var/tmp/<TMP>');
  // 8. Line:column references
  out = out.replace(/:\d+:\d+(?=[^\d]|$)/g, ':<N>:<N>');
  out = out.replace(/ at line \d+/gi, ' at line <N>');
  out = out.replace(/ line \d+/gi, ' line <N>');
  // 9. dir/file.ext:N and bare filename:line
  out = out.replace(/\b[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}:\d+/g, '<PATH>:<N>');
  out = out.replace(/\b[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}:\d+/g, '<FILE>.ext:<N>');
  // 10. Absolute paths
  out = out.replace(/\/[^\s:()<>"']*\/([^/\s:()<>"']+\.[a-zA-Z0-9]+)/g, '/<PATH>/$1');
  out = out.replace(/\/[^\s:()<>"']+\/([^/\s:()<>"']+)/g, '/<PATH>/$1');
  // 11. Relative file paths with extensions
  out = out.replace(/\b[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}\b/g, '<PATH>');
  // 12. Version numbers
  out = out.replace(/\bv?\d+\.\d+\.\d+[a-zA-Z0-9._-]*/g, '<VER>');
  // 13. ISO timestamps
  out = out.replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, '<TS>');
  // 14. Process IDs
  out = out.replace(/pid \d+/gi, 'pid <PID>');
  // 15. Rust error codes
  out = out.replace(/error\[E\d+\]/g, 'error[E<N>]');
  // 16-17. Quoted strings >3 chars
  out = out.replace(/'[a-zA-Z0-9._/-]{4,}'/g, '<STR>');
  out = out.replace(/"[a-zA-Z0-9._/-]{4,}"/g, '<STR>');
  // 18. Generic 4+ digit numbers
  out = out.replace(/\b\d{4,}\b/g, '<N>');
  // Collapse whitespace
  out = out.replace(/[ \t]+/g, ' ').replace(/\r?\n/g, ' ').trim();
  return out;
}

/**
 * Fuzzy normalization matching _brain_shoelace_normalize_fuzzy in brain.zsh
 */
export function normalizeFuzzy(raw: string): string {
  let out = stripAnsi(raw.slice(0, 2000));
  out = out.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>');
  out = out.replace(/\b[0-9a-f]{40}\b/g, '<HASH>');
  out = out.replace(/\/home\/[a-zA-Z0-9._-]+/g, '/home/<USER>');
  out = out.replace(/\/Users\/[a-zA-Z0-9._-]+/g, '/Users/<USER>');
  out = out.replace(/\/tmp\/[a-zA-Z0-9._-]+/g, '/tmp');
  out = out.replace(/:\d+:\d+/g, ':<N>:<N>');
  out = out.replace(/ line \d+/gi, ' line <N>');
  out = out.replace(/\b[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}:\d+/g, '<PATH>:<N>');
  out = out.replace(/\b[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}:\d+/g, '<FILE>.ext:<N>');
  out = out.replace(/\b[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}\b/g, '<PATH>');
  out = out.replace(/\b\d{5,}\b/g, '<N>');
  out = out.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '<IP>');
  out = out.replace(/[ \t]+/g, ' ').replace(/\r?\n/g, ' ').trim();
  return out;
}

export function computeSignature(normalized: string): string {
  return sha256Hex(normalized);
}

/**
 * Risk classifier matching _brain_shoelace_classify_risk in brain.zsh
 */
export function classifyRisk(command: string): RiskLevel {
  const lower = command.trim().toLowerCase();

  // High risk: destructive operations
  if (/\brm\s+-rf\b/.test(lower) && !/node_modules|\.cache/.test(lower)) {
    return 'high';
  }
  if (
    /(?:^|[;&|]\s*)(?:mkfs|dd|format|wipefs|shred|fdisk)\b/.test(lower) ||
    /\bparted\s+mklabel\b/.test(lower) ||
    /\bgit\s+reset\s+--hard\b/.test(lower) ||
    /\bchmod\s+-r\b/.test(lower) ||
    /\bchown\s+-r\b/.test(lower) ||
    /\bgit\s+push\s+--force\b/.test(lower)
  ) {
    return 'high';
  }

  // Caution: elevated privileges or system state mutation
  if (
    /\bsudo\b/.test(lower) ||
    /\bpacman\s+-s[^y]/.test(lower) ||
    /\bapt(?:-get)?\s+install\b/.test(lower) ||
    /\b(?:yay|paru)\s+-s\b/.test(lower) ||
    /\bnpm\s+install\s+-g\b/.test(lower) ||
    /\bpip3?\s+install\b/.test(lower) ||
    /\bchmod\b/.test(lower) ||
    /\bchown\b/.test(lower) ||
    /\bsystemctl\s+(?:restart|stop)\b/.test(lower) ||
    /\bdocker\s+rmi?\b/.test(lower)
  ) {
    return 'caution';
  }

  return 'safe';
}

/**
 * Toolchain extractor matching _brain_shoelace_extract_toolchain
 */
export function extractToolchain(command: string, projectFiles: string[] = []): string {
  const cmd = command.trim().toLowerCase();
  if (/^(npm|npx|yarn|pnpm)\b/.test(cmd)) return 'npm';
  if (/^(pip|pip3|python|python3|pytest|uvicorn)\b/.test(cmd)) return 'python';
  if (/^(cargo|rustc)\b/.test(cmd)) return 'rust';
  if (/^go\b/.test(cmd)) return 'go';
  if (/^(docker|docker-compose)\b/.test(cmd)) return 'docker';
  if (/^git\b/.test(cmd)) return 'git';
  if (/^(apt|apt-get|dpkg)\b/.test(cmd)) return 'apt';
  if (/^(pacman|yay|paru)\b/.test(cmd)) return 'pacman';
  if (/^nix\b/.test(cmd)) return 'nix';
  if (/^(make|cmake)\b/.test(cmd)) return 'build';
  if (/^(systemctl|journalctl)\b/.test(cmd)) return 'systemd';

  const fileSet = new Set(projectFiles);
  if (fileSet.has('package.json')) return 'npm';
  if (fileSet.has('Cargo.toml')) return 'rust';
  if (fileSet.has('pyproject.toml') || fileSet.has('requirements.txt')) return 'python';
  if (fileSet.has('go.mod')) return 'go';
  if (fileSet.has('docker-compose.yml') || fileSet.has('Dockerfile')) return 'docker';
  return 'unknown';
}

export function computeProjectFingerprint(key: string): string {
  return sha256Hex(key).slice(0, 32);
}

/**
 * 5-factor confidence scoring (0-100) matching _brain_shoelace_confidence in brain.zsh
 */
export function calculateConfidence(
  fix: ShoelaceFixRecord,
  error: ShoelaceErrorRecord,
  matchType: MatchType,
  currentProjectFp: string,
  currentToolchain: string,
  nowMs: number = Date.now()
): ConfidenceBreakdown {
  // 1. Success rate factor (0-40) scaled by log(total + 1) / log(101)
  const total = fix.successCount + fix.failureCount;
  let successRate = 0;
  if (total > 0) {
    const ratio = fix.successCount / total;
    const scale = Math.min(1, Math.log(total + 1) / Math.log(101));
    successRate = Math.round(ratio * 40 * scale);
  }

  // 2. Recency factor (0-20): exponential decay over 30-day constant
  let recency = 0;
  if (fix.lastSuccess) {
    const daysSince = Math.max(0, (nowMs - Date.parse(fix.lastSuccess)) / (1000 * 60 * 60 * 24));
    recency = Math.max(0, Math.round(20 * Math.exp(-daysSince / 30)));
  }

  // 3. Similarity factor (exact: 20, fuzzy: 12)
  const similarity = matchType === 'exact' ? 20 : 12;

  // 4. Project match (0 or 10)
  const projectMatch = currentProjectFp && error.projectFingerprint === currentProjectFp ? 10 : 0;

  // 5. Toolchain match (0 or 10)
  const toolchainMatch =
    currentToolchain && currentToolchain !== 'unknown' && error.commandType === currentToolchain
      ? 10
      : 0;

  return {
    total: Math.min(100, successRate + recency + similarity + projectMatch + toolchainMatch),
    successRate,
    recency,
    similarity,
    projectMatch,
    toolchainMatch,
  };
}

export function recallError(
  store: ShoelaceStore,
  errorText: string,
  context: { projectFingerprint: string; toolchain: string; nowMs?: number }
): {
  normalizedExact: string;
  normalizedFuzzy: string;
  signatureExact: string;
  signatureFuzzy: string;
  matches: RecallMatch[];
} {
  const normalizedExact = normalizeExact(errorText);
  const normalizedFuzzy = normalizeFuzzy(errorText);
  const signatureExact = computeSignature(normalizedExact);
  const signatureFuzzy = computeSignature(normalizedFuzzy);

  const exactErrors = store.errors.filter((e) => e.signature === signatureExact);
  const fuzzyErrors =
    exactErrors.length === 0
      ? store.errors.filter((e) => e.signatureFuzzy === signatureFuzzy)
      : [];

  const matchType: MatchType = exactErrors.length > 0 ? 'exact' : 'fuzzy';
  const targetErrors = exactErrors.length > 0 ? exactErrors : fuzzyErrors;

  const matches: RecallMatch[] = [];
  for (const err of targetErrors) {
    const errFixes = store.fixes
      .filter((f) => f.errorId === err.id)
      .sort((a, b) => b.successCount - a.successCount)
      .slice(0, 3);

    for (const fix of errFixes) {
      const confidence = calculateConfidence(
        fix,
        err,
        matchType,
        context.projectFingerprint,
        context.toolchain,
        context.nowMs
      );
      const total = fix.successCount + fix.failureCount;
      const successRatePct = total > 0 ? Math.round((fix.successCount * 100) / total) : 0;
      const reasons: string[] = [];
      if (matchType === 'exact') {
        reasons.push('Exact SHA-256 signature match (100%)');
      } else {
        reasons.push('Fuzzy pattern signature match');
      }
      if (confidence.projectMatch > 0) reasons.push('Same project fingerprint');
      if (confidence.toolchainMatch > 0) reasons.push(`Same toolchain (${err.commandType})`);
      if (fix.successCount > 0) reasons.push(`Succeeded ${fix.successCount}x previously`);

      matches.push({
        matchType,
        confidence,
        error: err,
        fix,
        successRatePct,
        reasons,
      });
    }
  }

  matches.sort((a, b) => b.confidence.total - a.confidence.total);

  return {
    normalizedExact,
    normalizedFuzzy,
    signatureExact,
    signatureFuzzy,
    matches: matches.slice(0, 3),
  };
}

export interface LearnFixInput {
  errorText: string;
  fixText: string;
  command: string;
  exitCode: number;
  cwd: string;
  projectFingerprint: string;
  projectFiles?: string[];
  nowIso?: string;
}

export function learnFix(
  store: ShoelaceStore,
  input: LearnFixInput
): { store: ShoelaceStore; errorId: number; fixId: number; riskLevel: RiskLevel } {
  const errTrim = input.errorText.trim();
  const fixTrim = input.fixText.trim();
  if (!errTrim || !fixTrim) {
    throw new Error('Error text and fix command are both required.');
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const normExact = normalizeExact(errTrim);
  const normFuzzy = normalizeFuzzy(errTrim);
  const sigExact = computeSignature(normExact);
  const sigFuzzy = computeSignature(normFuzzy);
  const riskLevel = classifyRisk(fixTrim);
  const toolchain = extractToolchain(input.command, input.projectFiles);

  const existing = store.errors.find((e) => e.signature === sigExact);
  let errorId: number;
  let nextErrorId = store.nextErrorId;
  let errors: ShoelaceErrorRecord[];

  if (existing) {
    errorId = existing.id;
    errors = store.errors.map((e) =>
      e.id === existing.id
        ? {
            ...e,
            seenCount: e.seenCount + 1,
            lastSeen: nowIso,
            command: input.command || e.command,
            cwd: input.cwd || e.cwd,
          }
        : e
    );
  } else {
    errorId = store.nextErrorId;
    nextErrorId = store.nextErrorId + 1;
    const newErr: ShoelaceErrorRecord = {
      id: errorId,
      signature: sigExact,
      signatureFuzzy: sigFuzzy,
      errorText: errTrim.slice(0, 2000),
      errorNormalized: normExact.slice(0, 2000),
      exitCode: input.exitCode,
      command: input.command || 'unknown',
      commandType: toolchain,
      cwd: input.cwd,
      projectFingerprint: input.projectFingerprint,
      seenCount: 1,
      firstSeen: nowIso,
      lastSeen: nowIso,
    };
    errors = [newErr, ...store.errors];
  }

  const fixId = store.nextFixId;
  const newFix: ShoelaceFixRecord = {
    id: fixId,
    errorId,
    fixText: fixTrim.slice(0, 2000),
    fixCommand: fixTrim.slice(0, 2000),
    riskLevel,
    successCount: 1,
    failureCount: 0,
    lastSuccess: nowIso,
    lastFailure: null,
    createdAt: nowIso,
  };

  const newSession: ShoelaceSession = {
    id: store.nextSessionId,
    errorId,
    sessionId: `sl-${Date.now()}-${store.nextSessionId}`,
    state: 'resolved',
    failureCommand: input.command || 'manual-learn',
    fixCommand: fixTrim,
    attemptCount: 1,
    startedAt: nowIso,
    resolvedAt: nowIso,
  };

  return {
    store: {
      nextErrorId,
      nextFixId: store.nextFixId + 1,
      nextSessionId: store.nextSessionId + 1,
      errors,
      fixes: [newFix, ...store.fixes],
      sessions: [newSession, ...store.sessions],
    },
    errorId,
    fixId,
    riskLevel,
  };
}

export function recordFixApplication(
  store: ShoelaceStore,
  fixId: number,
  succeeded: boolean,
  nowIso: string = new Date().toISOString()
): ShoelaceStore {
  const fix = store.fixes.find((f) => f.id === fixId);
  if (!fix) return store;

  const fixes = store.fixes.map((f) =>
    f.id === fixId
      ? {
          ...f,
          successCount: succeeded ? f.successCount + 1 : f.successCount,
          failureCount: succeeded ? f.failureCount : f.failureCount + 1,
          lastSuccess: succeeded ? nowIso : f.lastSuccess,
          lastFailure: succeeded ? f.lastFailure : nowIso,
        }
      : f
  );

  const err = store.errors.find((e) => e.id === fix.errorId);
  const newSession: ShoelaceSession = {
    id: store.nextSessionId,
    errorId: fix.errorId,
    sessionId: `apply-${Date.now()}-${store.nextSessionId}`,
    state: succeeded ? 'resolved' : 'abandoned',
    failureCommand: err?.command ?? 'unknown',
    fixCommand: fix.fixText,
    attemptCount: 1,
    startedAt: nowIso,
    resolvedAt: nowIso,
  };

  return {
    ...store,
    nextSessionId: store.nextSessionId + 1,
    fixes,
    sessions: [newSession, ...store.sessions],
  };
}

export function forgetError(store: ShoelaceStore, errorId: number): ShoelaceStore {
  return {
    ...store,
    errors: store.errors.filter((e) => e.id !== errorId),
    fixes: store.fixes.filter((f) => f.errorId !== errorId),
    sessions: store.sessions.filter((s) => s.errorId !== errorId),
  };
}

export function clearStore(): ShoelaceStore {
  return {
    nextErrorId: 1,
    nextFixId: 1,
    nextSessionId: 1,
    errors: [],
    fixes: [],
    sessions: [],
  };
}

export function computeStats(store: ShoelaceStore): ShoelaceStats {
  const uniqueErrors = store.errors.length;
  const savedFixes = store.fixes.length;
  const totalOccurrences = store.errors.reduce((sum, e) => sum + e.seenCount, 0);
  const fixSuccesses = store.fixes.reduce((sum, f) => sum + f.successCount, 0);
  const fixFailures = store.fixes.reduce((sum, f) => sum + f.failureCount, 0);
  const totalAttempts = fixSuccesses + fixFailures;
  const overallSuccessRate = totalAttempts > 0 ? Math.round((fixSuccesses * 100) / totalAttempts) : 0;
  const sessionsResolved = store.sessions.filter((s) => s.state === 'resolved').length;
  const sessionsAbandoned = store.sessions.filter((s) => s.state === 'abandoned').length;

  const ecoMap = new Map<string, number>();
  for (const err of store.errors) {
    if (err.commandType && err.commandType !== 'unknown') {
      ecoMap.set(err.commandType, (ecoMap.get(err.commandType) ?? 0) + 1);
    }
  }
  const topEcosystems = Array.from(ecoMap.entries())
    .map(([ecosystem, count]) => ({ ecosystem, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    uniqueErrors,
    savedFixes,
    totalOccurrences,
    fixSuccesses,
    fixFailures,
    overallSuccessRate,
    sessionsResolved,
    sessionsAbandoned,
    topEcosystems,
  };
}

export function createSeedShoelaceStore(): ShoelaceStore {
  const baseNow = Date.parse('2026-11-28T11:30:00Z');
  const isoAgo = (days: number) => new Date(baseNow - days * 86400 * 1000).toISOString();

  const seeds: Array<{
    errorText: string;
    command: string;
    commandType: string;
    exitCode: number;
    cwd: string;
    projectKey: string;
    seenCount: number;
    fixText: string;
    successCount: number;
    failureCount: number;
    daysAgo: number;
  }> = [
    {
      errorText: `error[E0308]: mismatched types\n  --> src/router.rs:42:18\n   |\n42 |     let port: u16 = env_port;\n   |               ---   ^^^^^^^^ expected u16, found String`,
      command: 'cargo build',
      commandType: 'rust',
      exitCode: 101,
      cwd: '/home/dev/api-gateway-rs',
      projectKey: 'rust:api-gateway-rs',
      seenCount: 9,
      fixText: 'cargo check --message-format=short && cargo clippy --fix --allow-dirty',
      successCount: 8,
      failureCount: 1,
      daysAgo: 1,
    },
    {
      errorText: `Error: listen EADDRINUSE: address already in use 0.0.0.0:3000\n    at Server.setupListenHandle [as _listen2] (node:net:1908:16)\n    at Object.<anonymous> (/home/dev/storefront-next/server.ts:24:11)`,
      command: 'npm run dev',
      commandType: 'npm',
      exitCode: 1,
      cwd: '/home/dev/storefront-next',
      projectKey: 'npm:storefront-next',
      seenCount: 14,
      fixText: 'fuser -k 3000/tcp && npm run dev',
      successCount: 13,
      failureCount: 0,
      daysAgo: 2,
    },
    {
      errorText: `Traceback (most recent call last):\n  File "/home/dev/ml-service-fastapi/app/main.py", line 19, in <module>\n    import uvicorn\nModuleNotFoundError: No module named 'uvicorn'`,
      command: 'python3 -m uvicorn app.main:app',
      commandType: 'python',
      exitCode: 1,
      cwd: '/home/dev/ml-service-fastapi',
      projectKey: 'python:ml-service-fastapi',
      seenCount: 6,
      fixText: 'pip install -r requirements.txt',
      successCount: 5,
      failureCount: 1,
      daysAgo: 4,
    },
    {
      errorText: `fatal: refusing to merge unrelated histories\nCONFLICT (add/add): Merge conflict in src/config.ts`,
      command: 'git pull origin main',
      commandType: 'git',
      exitCode: 128,
      cwd: '/home/dev/storefront-next',
      projectKey: 'npm:storefront-next',
      seenCount: 4,
      fixText: 'git reset --hard origin/main',
      successCount: 3,
      failureCount: 1,
      daysAgo: 7,
    },
    {
      errorText: `zsh: permission denied: ./install.sh`,
      command: './install.sh',
      commandType: 'unknown',
      exitCode: 126,
      cwd: '/home/dev/brain.zsh',
      projectKey: 'git:brain.zsh',
      seenCount: 5,
      fixText: 'chmod +x ./install.sh',
      successCount: 5,
      failureCount: 0,
      daysAgo: 3,
    },
    {
      errorText: `./cmd/worker.go:88:12: undefined: metrics.NewRegistry\nFAIL github.com/acme/worker/cmd [build failed]`,
      command: 'go test ./...',
      commandType: 'go',
      exitCode: 2,
      cwd: '/home/dev/worker-go',
      projectKey: 'go:worker-go',
      seenCount: 3,
      fixText: 'go mod tidy && go test ./...',
      successCount: 3,
      failureCount: 0,
      daysAgo: 5,
    },
  ];

  const errors: ShoelaceErrorRecord[] = [];
  const fixes: ShoelaceFixRecord[] = [];
  const sessions: ShoelaceSession[] = [];

  seeds.forEach((s, idx) => {
    const id = idx + 1;
    const normExact = normalizeExact(s.errorText);
    const normFuzzy = normalizeFuzzy(s.errorText);
    const ts = isoAgo(s.daysAgo);

    errors.push({
      id,
      signature: computeSignature(normExact),
      signatureFuzzy: computeSignature(normFuzzy),
      errorText: s.errorText,
      errorNormalized: normExact,
      exitCode: s.exitCode,
      command: s.command,
      commandType: s.commandType,
      cwd: s.cwd,
      projectFingerprint: computeProjectFingerprint(s.projectKey),
      seenCount: s.seenCount,
      firstSeen: isoAgo(s.daysAgo + 12),
      lastSeen: ts,
    });

    fixes.push({
      id,
      errorId: id,
      fixText: s.fixText,
      fixCommand: s.fixText,
      riskLevel: classifyRisk(s.fixText),
      successCount: s.successCount,
      failureCount: s.failureCount,
      lastSuccess: ts,
      lastFailure: s.failureCount > 0 ? isoAgo(s.daysAgo + 4) : null,
      createdAt: isoAgo(s.daysAgo + 10),
    });

    sessions.push({
      id,
      errorId: id,
      sessionId: `seed-session-${id}`,
      state: 'resolved',
      failureCommand: s.command,
      fixCommand: s.fixText,
      attemptCount: 1,
      startedAt: ts,
      resolvedAt: ts,
    });
  });

  return {
    nextErrorId: errors.length + 1,
    nextFixId: fixes.length + 1,
    nextSessionId: sessions.length + 1,
    errors,
    fixes,
    sessions,
  };
}
