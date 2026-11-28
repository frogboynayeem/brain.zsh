// Normalization Diff Tracer & Zsh (z) Argv Safety Auditor

import {
  classifyRisk,
  computeSignature,
  normalizeExact,
  normalizeFuzzy,
  RiskLevel,
  stripAnsi,
} from './shoelace';

export interface NormalizationHit {
  rule: string;
  placeholder: string;
  count: number;
}

export interface NormalizationSegment {
  text: string;
  replaced: boolean;
  rule?: string;
}

export interface TraceDiffReport {
  rawA: string;
  rawB: string;
  exactA: string;
  exactB: string;
  fuzzyA: string;
  fuzzyB: string;
  sigExactA: string;
  sigExactB: string;
  sigFuzzyA: string;
  sigFuzzyB: string;
  verdict: 'exact_collision' | 'fuzzy_collision' | 'divergent';
  hitsA: NormalizationHit[];
  hitsB: NormalizationHit[];
  segmentsA: NormalizationSegment[];
  segmentsB: NormalizationSegment[];
}

const RULE_PATTERNS: Array<{ rule: string; placeholder: string; regex: RegExp }> = [
  { rule: 'UUID', placeholder: '<UUID>', regex: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi },
  { rule: 'Container ID', placeholder: '<CID>', regex: /\b[0-9a-f]{64}\b/g },
  { rule: 'Hex Hash', placeholder: '<HEX>', regex: /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g },
  { rule: 'IP Address', placeholder: '<IP>', regex: /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g },
  { rule: 'Port', placeholder: '<PORT>', regex: /port \d+/gi },
  { rule: 'Home Path', placeholder: '/home/<USER>', regex: /\/(?:home|Users)\/[a-zA-Z0-9._-]+/g },
  { rule: 'Temp Path', placeholder: '/tmp/<TMP>', regex: /\/(?:var\/)?tmp\/[a-zA-Z0-9._-]+/g },
  { rule: 'Line:Col', placeholder: ':<N>:<N>', regex: /:\d+:\d+|(?: at)? line \d+/gi },
  { rule: 'File Path', placeholder: '<PATH>', regex: /\b[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+\.[a-zA-Z]{1,4}\b/g },
  { rule: 'Semver', placeholder: '<VER>', regex: /\bv?\d+\.\d+\.\d+[a-zA-Z0-9._-]*/g },
  { rule: 'ISO Timestamp', placeholder: '<TS>', regex: /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g },
  { rule: 'Process ID', placeholder: 'pid <PID>', regex: /pid \d+/gi },
  { rule: 'Rust Error Code', placeholder: 'error[E<N>]', regex: /error\[E\d+\]/g },
];

export function analyzeNormalizationHits(raw: string): NormalizationHit[] {
  const clean = stripAnsi(raw);
  const hits: NormalizationHit[] = [];
  for (const spec of RULE_PATTERNS) {
    const matches = clean.match(spec.regex);
    if (matches && matches.length > 0) {
      hits.push({
        rule: spec.rule,
        placeholder: spec.placeholder,
        count: matches.length,
      });
    }
  }
  return hits;
}

export function segmentNormalizedText(normalized: string): NormalizationSegment[] {
  const tokenRegex = /(<UUID>|<CID>|<HEX>|<IP>|<PORT>|<USER>|<TMP>|<N>|<PATH>|<FILE>|<VER>|<TS>|<PID>|<STR>|error\[E<N>\])/g;
  const segments: NormalizationSegment[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ text: normalized.slice(lastIdx, match.index), replaced: false });
    }
    segments.push({ text: match[0], replaced: true, rule: match[0] });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < normalized.length) {
    segments.push({ text: normalized.slice(lastIdx), replaced: false });
  }
  return segments;
}

export function compareNormalizationTraces(rawA: string, rawB: string): TraceDiffReport {
  const exactA = normalizeExact(rawA);
  const exactB = normalizeExact(rawB);
  const fuzzyA = normalizeFuzzy(rawA);
  const fuzzyB = normalizeFuzzy(rawB);
  const sigExactA = computeSignature(exactA);
  const sigExactB = computeSignature(exactB);
  const sigFuzzyA = computeSignature(fuzzyA);
  const sigFuzzyB = computeSignature(fuzzyB);

  let verdict: TraceDiffReport['verdict'] = 'divergent';
  if (sigExactA === sigExactB && exactA.length > 0) {
    verdict = 'exact_collision';
  } else if (sigFuzzyA === sigFuzzyB && fuzzyA.length > 0) {
    verdict = 'fuzzy_collision';
  }

  return {
    rawA,
    rawB,
    exactA,
    exactB,
    fuzzyA,
    fuzzyB,
    sigExactA,
    sigExactB,
    sigFuzzyA,
    sigFuzzyB,
    verdict,
    hitsA: analyzeNormalizationHits(rawA),
    hitsB: analyzeNormalizationHits(rawB),
    segmentsA: segmentNormalizedText(exactA),
    segmentsB: segmentNormalizedText(exactB),
  };
}

// ── Zsh (z)-style non-expanding argv tokenizer & Safety Auditor ─────────────

export interface AuditRuleHit {
  severity: 'high' | 'caution' | 'info';
  code: string;
  label: string;
  detail: string;
}

export interface CommandAuditReport {
  raw: string;
  argv: string[];
  executable: string;
  riskLevel: RiskLevel;
  hasShellExpansionHazard: boolean;
  rules: AuditRuleHit[];
  confirmationTier: string;
  dryRunTrace: string[];
}

export function tokenizeSafeArgv(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escapeNext = false;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (escapeNext) {
      current += ch;
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      escapeNext = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (/\s/.test(ch) && !inSingle && !inDouble) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function auditFixCommand(rawCommand: string): CommandAuditReport {
  const raw = rawCommand.trim();
  const argv = tokenizeSafeArgv(raw);
  const executable = argv[0] ?? '';
  const riskLevel = raw ? classifyRisk(raw) : 'safe';
  const rules: AuditRuleHit[] = [];
  let hasShellExpansionHazard = false;

  // Check shell injection / metacharacter hazards that argv-only execution neutralizes
  if (/\$\([^)]*\)|`[^`]*`/.test(raw)) {
    hasShellExpansionHazard = true;
    rules.push({
      severity: 'high',
      code: 'CMD_SUBST',
      label: 'Command substitution detected',
      detail: 'Contains $(...) or backticks. Zsh (z) argv execution passes this literally instead of evaluating it via eval.',
    });
  }

  if (/(?:&&|\|\||;|\|)/.test(raw)) {
    hasShellExpansionHazard = true;
    rules.push({
      severity: 'caution',
      code: 'SHELL_CHAIN',
      label: 'Shell operator / command chain',
      detail: 'Operators like &&, ||, ;, or | require explicit subshell handling; direct argv execution will treat them as literal arguments.',
    });
  }

  if (/[<>]/.test(raw)) {
    hasShellExpansionHazard = true;
    rules.push({
      severity: 'caution',
      code: 'IO_REDIRECT',
      label: 'I/O redirection operator',
      detail: 'Redirection (> or <) is disabled in non-expanding argv execution to prevent accidental file truncation.',
    });
  }

  if (/\$[A-Za-z_][A-Za-z0-9_]*/.test(raw)) {
    rules.push({
      severity: 'info',
      code: 'ENV_LITERAL',
      label: 'Unexpanded variable reference',
      detail: 'Environment variables are not expanded by direct argv execution; pass literal paths or explicit values.',
    });
  }

  // Risk classifier rule explanations
  const lower = raw.toLowerCase();
  if (/\brm\s+-rf\b/.test(lower) && !/node_modules|\.cache/.test(lower)) {
    rules.push({
      severity: 'high',
      code: 'DESTRUCTIVE_RM',
      label: 'Recursive force delete (rm -rf)',
      detail: 'Targets paths outside node_modules and .cache. Escalated to High risk with double confirmation.',
    });
  }
  if (/\bgit\s+(?:reset\s+--hard|push\s+--force)\b/.test(lower)) {
    rules.push({
      severity: 'high',
      code: 'GIT_HISTORY_REWRITE',
      label: 'Destructive Git operation',
      detail: 'Can discard uncommitted work or rewrite remote history. Escalated to High risk.',
    });
  }
  if (/(?:^|[;&|]\s*)(?:mkfs|dd|format|wipefs|shred|fdisk)\b/.test(lower)) {
    rules.push({
      severity: 'high',
      code: 'DISK_MUTATION',
      label: 'Low-level disk/filesystem utility',
      detail: 'Blocked from auto-execution; requires typing "yes" plus the exact command.',
    });
  }
  if (/\bsudo\b/.test(lower)) {
    rules.push({
      severity: 'caution',
      code: 'PRIVILEGE_ESCALATION',
      label: 'Elevated privileges (sudo)',
      detail: 'Modifies host state as root. Requires explicit Caution confirmation.',
    });
  }
  if (/\b(?:apt(?:-get)?\s+install|pip3?\s+install|npm\s+install\s+-g|chmod|chown|systemctl\s+(?:restart|stop)|docker\s+rmi?)\b/.test(lower)) {
    rules.push({
      severity: 'caution',
      code: 'STATE_MUTATION',
      label: 'Package or system state mutation',
      detail: 'Alters installed packages, permissions, containers, or services. Classified as Caution.',
    });
  }

  if (rules.length === 0 && raw) {
    rules.push({
      severity: 'info',
      code: 'CLEAN_ARGV',
      label: 'Clean direct argv invocation',
      detail: 'No destructive flags or shell expansion tokens detected. Eligible for 1-click Safe execution.',
    });
  }

  const effectiveRisk: RiskLevel =
    riskLevel === 'high' || rules.some((r) => r.severity === 'high')
      ? 'high'
      : riskLevel === 'caution'
        ? 'caution'
        : 'safe';

  const confirmationTier =
    effectiveRisk === 'high'
      ? 'Tier 3 (High): Type "yes" + exact command match'
      : effectiveRisk === 'caution'
        ? 'Tier 2 (Caution): Explicit [y/N] confirmation'
        : 'Tier 1 (Safe): Default-yes [Y/n] execution';

  const dryRunTrace = raw
    ? [
        `[1/4] Tokenized with Zsh (z) rules -> ${argv.length} argument(s), NO eval() expansion`,
        `[2/4] Executable binary: ${executable || '(empty)'}`,
        `[3/4] Argv vector: ${JSON.stringify(argv)}`,
        `[4/4] Gate decision: ${confirmationTier}`,
      ]
    : ['Enter a candidate fix command to inspect its safe argv trace.'];

  return {
    raw,
    argv,
    executable,
    riskLevel: effectiveRisk,
    hasShellExpansionHazard,
    rules,
    confirmationTier,
    dryRunTrace,
  };
}
