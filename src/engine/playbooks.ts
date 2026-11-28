// Portable Shoelace v2 Playbook Codec (JSON & YAML) with deterministic merge preview

import {
  classifyRisk,
  computeProjectFingerprint,
  computeSignature,
  normalizeExact,
  normalizeFuzzy,
  RiskLevel,
  ShoelaceErrorRecord,
  ShoelaceFixRecord,
  ShoelaceStore,
} from './shoelace';

export type PlaybookFormat = 'json' | 'yaml';

export interface PlaybookEntry {
  errorNormalized: string;
  errorSample: string;
  signature: string;
  signatureFuzzy: string;
  command: string;
  commandType: string;
  exitCode: number;
  fixText: string;
  riskLevel: RiskLevel;
  successCount: number;
  failureCount: number;
}

export interface ShoelacePlaybook {
  version: '1.0';
  name: string;
  exportedAt: string;
  entries: PlaybookEntry[];
}

export interface PlaybookImportPreview {
  playbookName: string;
  totalEntries: number;
  newEntries: PlaybookEntry[];
  mergedEntries: PlaybookEntry[];
  skippedInvalid: number;
}

export function buildPlaybookFromStore(
  store: ShoelaceStore,
  name = 'team-shoelace-playbook'
): ShoelacePlaybook {
  const entries: PlaybookEntry[] = [];
  for (const err of store.errors) {
    const linkedFixes = store.fixes.filter((f) => f.errorId === err.id);
    if (linkedFixes.length === 0) continue;
    for (const fix of linkedFixes) {
      // Strip user home paths from exported error sample for portability
      const portableSample = err.errorText
        .replace(/\/home\/[a-zA-Z0-9._-]+/g, '/home/<USER>')
        .replace(/\/Users\/[a-zA-Z0-9._-]+/g, '/Users/<USER>');
      entries.push({
        errorNormalized: err.errorNormalized,
        errorSample: portableSample,
        signature: err.signature,
        signatureFuzzy: err.signatureFuzzy,
        command: err.command,
        commandType: err.commandType,
        exitCode: err.exitCode,
        fixText: fix.fixText,
        riskLevel: fix.riskLevel,
        successCount: fix.successCount,
        failureCount: fix.failureCount,
      });
    }
  }

  return {
    version: '1.0',
    name,
    exportedAt: new Date().toISOString(),
    entries,
  };
}

function escapeYamlString(val: string): string {
  const clean = val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');
  return `"${clean}"`;
}

function unescapeYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const inner = trimmed.slice(1, -1);
    if (trimmed.startsWith('"')) {
      return inner.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    return inner.replace(/''/g, "'");
  }
  return trimmed;
}

export function serializePlaybook(playbook: ShoelacePlaybook, format: PlaybookFormat): string {
  if (format === 'json') {
    return JSON.stringify(playbook, null, 2);
  }

  const lines: string[] = [
    `version: ${escapeYamlString(playbook.version)}`,
    `name: ${escapeYamlString(playbook.name)}`,
    `exportedAt: ${escapeYamlString(playbook.exportedAt)}`,
    'entries:',
  ];

  if (playbook.entries.length === 0) {
    lines[lines.length - 1] = 'entries: []';
    return lines.join('\n');
  }

  for (const entry of playbook.entries) {
    lines.push(`  - commandType: ${escapeYamlString(entry.commandType)}`);
    lines.push(`    command: ${escapeYamlString(entry.command)}`);
    lines.push(`    exitCode: ${entry.exitCode}`);
    lines.push(`    errorSample: ${escapeYamlString(entry.errorSample)}`);
    lines.push(`    errorNormalized: ${escapeYamlString(entry.errorNormalized)}`);
    lines.push(`    signature: ${escapeYamlString(entry.signature)}`);
    lines.push(`    signatureFuzzy: ${escapeYamlString(entry.signatureFuzzy)}`);
    lines.push(`    fixText: ${escapeYamlString(entry.fixText)}`);
    lines.push(`    riskLevel: ${escapeYamlString(entry.riskLevel)}`);
    lines.push(`    successCount: ${entry.successCount}`);
    lines.push(`    failureCount: ${entry.failureCount}`);
  }

  return lines.join('\n');
}

function parseSimpleYamlPlaybook(raw: string): Record<string, unknown> {
  const lines = raw.split(/\r?\n/);
  const root: Record<string, unknown> = { entries: [] };
  const entries: Array<Record<string, unknown>> = [];
  let inEntries = false;
  let current: Record<string, unknown> | null = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    if (/^entries:\s*\[\]\s*$/.test(line.trim())) {
      inEntries = false;
      continue;
    }

    if (/^entries:\s*$/.test(line.trim())) {
      inEntries = true;
      continue;
    }

    if (!inEntries) {
      const m = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
      if (m) {
        root[m[1]] = unescapeYamlScalar(m[2]);
      }
      continue;
    }

    const itemStart = line.match(/^\s*-\s+([a-zA-Z0-9_]+):\s*(.*)$/);
    if (itemStart) {
      if (current) entries.push(current);
      current = {};
      const key = itemStart[1];
      const val = unescapeYamlScalar(itemStart[2]);
      current[key] = /^\d+$/.test(itemStart[2].trim()) ? Number(itemStart[2].trim()) : val;
      continue;
    }

    const propMatch = line.match(/^\s+([a-zA-Z0-9_]+):\s*(.*)$/);
    if (propMatch && current) {
      const key = propMatch[1];
      const rawVal = propMatch[2].trim();
      current[key] = /^\d+$/.test(rawVal) ? Number(rawVal) : unescapeYamlScalar(rawVal);
    }
  }

  if (current) entries.push(current);
  root.entries = entries;
  return root;
}

export function parsePlaybookText(raw: string): { playbook?: ShoelacePlaybook; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: 'Paste a JSON or YAML Shoelace playbook before importing.' };
  }

  let parsed: Record<string, unknown>;
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        return { error: 'Invalid JSON playbook: expected an object with an entries array.' };
      }
      parsed = obj as Record<string, unknown>;
    } catch (err) {
      return {
        error: `Malformed JSON: ${err instanceof Error ? err.message : 'syntax error'}`,
      };
    }
  } else {
    if (!trimmed.includes('entries:')) {
      return {
        error: 'Invalid YAML playbook: missing required "entries:" section.',
      };
    }
    parsed = parseSimpleYamlPlaybook(trimmed);
  }

  const rawEntries = parsed.entries;
  if (!Array.isArray(rawEntries)) {
    return { error: 'Playbook must include an "entries" list.' };
  }

  const normalizedEntries: PlaybookEntry[] = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const sample = String(rec.errorSample ?? rec.errorNormalized ?? '').trim();
    const fixText = String(rec.fixText ?? '').trim();
    if (!sample || !fixText) continue;

    const normExact = String(rec.errorNormalized || normalizeExact(sample)).trim();
    const normFuzzy = normalizeFuzzy(sample);
    const sigExact = String(rec.signature || computeSignature(normExact)).trim();
    const sigFuzzy = String(rec.signatureFuzzy || computeSignature(normFuzzy)).trim();
    const risk = classifyRisk(fixText);

    normalizedEntries.push({
      errorNormalized: normExact,
      errorSample: sample,
      signature: sigExact,
      signatureFuzzy: sigFuzzy,
      command: String(rec.command || 'imported').trim(),
      commandType: String(rec.commandType || 'unknown').trim(),
      exitCode: Number.isFinite(Number(rec.exitCode)) ? Number(rec.exitCode) : 1,
      fixText,
      riskLevel: risk,
      successCount: Math.max(1, Number(rec.successCount) || 1),
      failureCount: Math.max(0, Number(rec.failureCount) || 0),
    });
  }

  if (normalizedEntries.length === 0) {
    return {
      error: 'No valid entries found. Each entry requires at least errorSample (or errorNormalized) and fixText.',
    };
  }

  return {
    playbook: {
      version: '1.0',
      name: String(parsed.name || 'imported-playbook'),
      exportedAt: String(parsed.exportedAt || new Date().toISOString()),
      entries: normalizedEntries,
    },
  };
}

export function previewPlaybookImport(
  store: ShoelaceStore,
  playbook: ShoelacePlaybook
): PlaybookImportPreview {
  const existingSigs = new Set(store.errors.map((e) => e.signature));
  const newEntries: PlaybookEntry[] = [];
  const mergedEntries: PlaybookEntry[] = [];

  for (const entry of playbook.entries) {
    if (existingSigs.has(entry.signature)) {
      mergedEntries.push(entry);
    } else {
      newEntries.push(entry);
    }
  }

  return {
    playbookName: playbook.name,
    totalEntries: playbook.entries.length,
    newEntries,
    mergedEntries,
    skippedInvalid: 0,
  };
}

export function applyPlaybookImport(
  store: ShoelaceStore,
  playbook: ShoelacePlaybook,
  mode: 'merge' | 'replace' = 'merge',
  nowIso: string = new Date().toISOString()
): ShoelaceStore {
  const baseStore: ShoelaceStore =
    mode === 'replace'
      ? { nextErrorId: 1, nextFixId: 1, nextSessionId: 1, errors: [], fixes: [], sessions: [] }
      : {
          ...store,
          errors: [...store.errors],
          fixes: [...store.fixes],
          sessions: [...store.sessions],
        };

  let nextErrorId = baseStore.nextErrorId;
  let nextFixId = baseStore.nextFixId;

  for (const entry of playbook.entries) {
    const existingErr = baseStore.errors.find((e) => e.signature === entry.signature);
    let errorId: number;

    if (existingErr) {
      errorId = existingErr.id;
      const idx = baseStore.errors.findIndex((e) => e.id === existingErr.id);
      baseStore.errors[idx] = {
        ...existingErr,
        seenCount: existingErr.seenCount + 1,
        lastSeen: nowIso,
      };
    } else {
      errorId = nextErrorId++;
      const newErr: ShoelaceErrorRecord = {
        id: errorId,
        signature: entry.signature,
        signatureFuzzy: entry.signatureFuzzy,
        errorText: entry.errorSample,
        errorNormalized: entry.errorNormalized,
        exitCode: entry.exitCode,
        command: entry.command,
        commandType: entry.commandType,
        cwd: `/playbook/${playbook.name}`,
        projectFingerprint: computeProjectFingerprint(`playbook:${entry.commandType}`),
        seenCount: Math.max(1, entry.successCount),
        firstSeen: nowIso,
        lastSeen: nowIso,
      };
      baseStore.errors.unshift(newErr);
    }

    const existingFix = baseStore.fixes.find(
      (f) => f.errorId === errorId && f.fixText === entry.fixText
    );
    if (existingFix) {
      const fIdx = baseStore.fixes.findIndex((f) => f.id === existingFix.id);
      baseStore.fixes[fIdx] = {
        ...existingFix,
        successCount: Math.max(existingFix.successCount, entry.successCount),
        failureCount: Math.max(existingFix.failureCount, entry.failureCount),
        lastSuccess: nowIso,
      };
    } else {
      const newFix: ShoelaceFixRecord = {
        id: nextFixId++,
        errorId,
        fixText: entry.fixText,
        fixCommand: entry.fixText,
        riskLevel: classifyRisk(entry.fixText),
        successCount: entry.successCount,
        failureCount: entry.failureCount,
        lastSuccess: nowIso,
        lastFailure: null,
        createdAt: nowIso,
      };
      baseStore.fixes.unshift(newFix);
    }
  }

  return {
    ...baseStore,
    nextErrorId,
    nextFixId,
  };
}
