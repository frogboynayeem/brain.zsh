import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { parseStderr } from '../engine/errorParser';
import { ShoelacePlaybook } from '../engine/playbooks';
import { getPresetFingerprint, WorkspacePreset } from '../engine/projectDetect';
import {
  classifyRisk,
  computeStats,
  extractToolchain,
  recallError,
  RiskLevel,
  ShoelaceErrorRecord,
  ShoelaceFixRecord,
  ShoelaceStore,
} from '../engine/shoelace';
import { PlaybookModal } from './PlaybookModal';

interface ShoelaceViewProps {
  store: ShoelaceStore;
  activePreset: WorkspacePreset;
  lastStderr: string;
  lastCommand: string;
  lastExit: number;
  onLearnFix: (input: {
    errorText: string;
    fixText: string;
    command: string;
    exitCode: number;
  }) => void;
  onApplyFix: (fixId: number, succeeded: boolean) => void;
  onForgetError: (errorId: number) => void;
  onImportPlaybook: (playbook: ShoelacePlaybook, mode: 'merge' | 'replace') => void;
  onClearAll: () => void;
  onResetSeed: () => void;
}

const SAMPLE_ERRORS: Array<{ label: string; command: string; exitCode: number; stderr: string }> = [
  {
    label: 'Rust E0308',
    command: 'cargo build',
    exitCode: 101,
    stderr: `error[E0308]: mismatched types\n  --> src/router.rs:42:18\n   |\n42 |     let port: u16 = env_port;\n   |               ---   ^^^^^^^^ expected u16, found String`,
  },
  {
    label: 'Node EADDRINUSE',
    command: 'npm run dev',
    exitCode: 1,
    stderr: `Error: listen EADDRINUSE: address already in use 0.0.0.0:3000\n    at Server.setupListenHandle [as _listen2] (node:net:1908:16)\n    at Object.<anonymous> (/home/dev/storefront-next/server.ts:24:11)`,
  },
  {
    label: 'Python Module',
    command: 'python3 -m uvicorn app.main:app',
    exitCode: 1,
    stderr: `Traceback (most recent call last):\n  File "/home/dev/ml-service-fastapi/app/main.py", line 19, in <module>\n    import uvicorn\nModuleNotFoundError: No module named 'uvicorn'`,
  },
  {
    label: 'Git Conflict',
    command: 'git pull origin main',
    exitCode: 128,
    stderr: `fatal: refusing to merge unrelated histories\nCONFLICT (add/add): Merge conflict in src/config.ts`,
  },
  {
    label: 'Go Build',
    command: 'go test ./...',
    exitCode: 2,
    stderr: `./cmd/worker.go:88:12: undefined: metrics.NewRegistry\nFAIL github.com/acme/worker/cmd [build failed]`,
  },
];

interface ApplyModalState {
  fix: ShoelaceFixRecord;
  error: ShoelaceErrorRecord;
}

export const ShoelaceView: React.FC<ShoelaceViewProps> = ({
  store,
  activePreset,
  lastStderr,
  lastCommand,
  lastExit,
  onLearnFix,
  onApplyFix,
  onForgetError,
  onImportPlaybook,
  onClearAll,
  onResetSeed,
}) => {
  const [stderrInput, setStderrInput] = useState(lastStderr || activePreset.sampleStderr);
  const [commandInput, setCommandInput] = useState(lastCommand || activePreset.sampleCommand);
  const [exitInput, setExitInput] = useState(lastExit || activePreset.sampleExitCode || 1);

  const [learnErrorText, setLearnErrorText] = useState('');
  const [learnFixText, setLearnFixText] = useState('');
  const [learnCmdText, setLearnCmdText] = useState(activePreset.sampleCommand);
  const [learnValidationError, setLearnValidationError] = useState<string | null>(null);
  const [learnSuccessMessage, setLearnSuccessMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [ecosystemFilter, setEcosystemFilter] = useState<string>('all');

  const [applyModal, setApplyModal] = useState<ApplyModalState | null>(null);
  const [confirmWord, setConfirmWord] = useState('');
  const [confirmExactCmd, setConfirmExactCmd] = useState('');
  const [simulateOutcome, setSimulateOutcome] = useState<'success' | 'failure'>('success');
  const [modalError, setModalError] = useState<string | null>(null);

  const [playbookModalTab, setPlaybookModalTab] = useState<'export' | 'import' | null>(null);

  const stats = useMemo(() => computeStats(store), [store]);
  const fp = useMemo(() => getPresetFingerprint(activePreset), [activePreset]);
  const currentToolchain = useMemo(
    () => extractToolchain(commandInput, activePreset.files),
    [commandInput, activePreset.files]
  );

  const findings = useMemo(() => parseStderr(stderrInput, exitInput), [stderrInput, exitInput]);
  const recallResult = useMemo(
    () =>
      recallError(store, stderrInput, {
        projectFingerprint: fp,
        toolchain: currentToolchain,
      }),
    [store, stderrInput, fp, currentToolchain]
  );

  const previewRisk: RiskLevel | null = learnFixText.trim()
    ? classifyRisk(learnFixText.trim())
    : null;

  const ecosystems = useMemo(() => {
    const set = new Set<string>();
    store.errors.forEach((e) => {
      if (e.commandType && e.commandType !== 'unknown') set.add(e.commandType);
    });
    return ['all', ...Array.from(set).sort()];
  }, [store.errors]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return store.errors
      .map((err) => ({
        error: err,
        fix: store.fixes.find((f) => f.errorId === err.id) ?? null,
      }))
      .filter(({ error, fix }) => {
        if (ecosystemFilter !== 'all' && error.commandType !== ecosystemFilter) return false;
        if (!q) return true;
        return (
          error.errorText.toLowerCase().includes(q) ||
          error.command.toLowerCase().includes(q) ||
          (fix?.fixText.toLowerCase().includes(q) ?? false) ||
          error.commandType.toLowerCase().includes(q)
        );
      });
  }, [store.errors, store.fixes, searchQuery, ecosystemFilter]);

  const handleLearnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLearnSuccessMessage(null);
    const errVal = (learnErrorText || stderrInput).trim();
    const fixVal = learnFixText.trim();

    if (!errVal) {
      setLearnValidationError('Enter an error snippet or stderr trace to index.');
      return;
    }
    if (!fixVal) {
      setLearnValidationError('Enter the fix command that resolved this error.');
      return;
    }

    setLearnValidationError(null);
    onLearnFix({
      errorText: errVal,
      fixText: fixVal,
      command: learnCmdText.trim() || 'manual',
      exitCode: exitInput || 1,
    });
    setLearnFixText('');
    setLearnErrorText('');
    setLearnSuccessMessage(`Indexed fix (${classifyRisk(fixVal)} risk) into Shoelace memory.`);
  };

  const openApplyModal = (fix: ShoelaceFixRecord, error: ShoelaceErrorRecord) => {
    setApplyModal({ fix, error });
    setConfirmWord('');
    setConfirmExactCmd('');
    setSimulateOutcome('success');
    setModalError(null);
  };

  const handleConfirmApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyModal) return;

    if (applyModal.fix.riskLevel === 'high') {
      if (confirmWord.trim() !== 'yes') {
        setModalError('Type "yes" exactly to confirm this high-risk operation.');
        return;
      }
      if (confirmExactCmd.trim() !== applyModal.fix.fixText.trim()) {
        setModalError('Command mismatch — type the exact fix command to proceed.');
        return;
      }
    }

    onApplyFix(applyModal.fix.id, simulateOutcome === 'success');
    setApplyModal(null);
  };

  const renderRiskLabel = (risk: RiskLevel) => {
    if (risk === 'high') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400">
          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
          High risk
        </span>
      );
    }
    if (risk === 'caution') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          Caution
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
        Safe
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* KPI summary strip */}
      <section
        aria-label="Shoelace statistics"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Unique error signatures</p>
          <p
            className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums"
            data-testid="stat-unique-errors"
          >
            {stats.uniqueErrors}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.totalOccurrences} total occurrences seen
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Saved fixes</p>
          <p
            className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums"
            data-testid="stat-saved-fixes"
          >
            {stats.savedFixes}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Indexed with exact &amp; fuzzy SHA-256
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Overall fix rate</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {stats.overallSuccessRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.fixSuccesses} succeeded · {stats.fixFailures} failed
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Learning sessions</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {stats.sessionsResolved}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.sessionsResolved} resolved · {stats.sessionsAbandoned} abandoned
          </p>
        </div>
      </section>

      {/* Main 2-column split: Stderr Analyzer & Recall + Learn Fix Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Stderr Parser &amp; Shoelace Recall
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Normalizes paths, UUIDs, ports, IPs, and line numbers before exact and fuzzy signature lookup.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SAMPLE_ERRORS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setStderrInput(sample.stderr);
                    setCommandInput(sample.command);
                    setExitInput(sample.exitCode);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="stderr-cmd-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Failing command
                </label>
                <input
                  id="stderr-cmd-input"
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div>
                <label
                  htmlFor="stderr-exit-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Exit code
                </label>
                <input
                  id="stderr-exit-input"
                  type="number"
                  min={1}
                  max={255}
                  value={exitInput}
                  onChange={(e) => setExitInput(Number(e.target.value) || 1)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="stderr-trace-textarea"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Captured stderr trace
              </label>
              <textarea
                id="stderr-trace-textarea"
                rows={5}
                value={stderrInput}
                onChange={(e) => setStderrInput(e.target.value)}
                placeholder="Paste compiler, runtime, or shell stderr here..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          {/* Parsed error findings */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Parsed Error Findings</h2>
            {findings.map((f, i) => (
              <div key={i} className="text-sm text-slate-800 dark:text-slate-200 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{f.summary}</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    ecosystem: {f.ecosystem}
                  </span>
                  {f.file && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                        {f.file}
                        {f.line ? `:${f.line}` : ''}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs font-mono text-slate-600 dark:text-slate-400 break-all">{f.detail}</p>
              </div>
            ))}
          </div>

          {/* Normalized signature readout */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Normalized Signature Inspector
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                Exact SHA-256: {recallResult.signatureExact.slice(0, 16)} · Fuzzy:{' '}
                {recallResult.signatureFuzzy.slice(0, 16)}
              </span>
            </div>
            <p className="font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 break-all">
              {recallResult.normalizedExact || '(empty)'}
            </p>
          </div>

          {/* Recall results */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Shoelace Memory Recall</h2>
            {recallResult.matches.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 text-sm text-slate-600 dark:text-slate-400">
                No historical fix matches this signature yet. Save a fix using the form on the right to teach Shoelace.
              </div>
            ) : (
              recallResult.matches.map((match) => (
                <div
                  key={match.fix.id}
                  data-testid="recall-match-card"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Confidence {match.confidence.total}%
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{match.matchType === 'exact' ? 'Exact signature' : 'Fuzzy pattern'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Success {match.successRatePct}% ({match.fix.successCount}/
                          {match.fix.successCount + match.fix.failureCount})
                        </span>
                        <span aria-hidden="true">·</span>
                        {renderRiskLabel(match.fix.riskLevel)}
                      </div>
                      <p className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                        {match.fix.fixText}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => openApplyModal(match.fix, match.error)}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Apply Fix
                    </button>
                  </div>

                  {/* 5-factor confidence breakdown */}
                  <div className="grid grid-cols-5 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <div>
                      <span className="block text-slate-400 dark:text-slate-500">Success</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {match.confidence.successRate}/40
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-400 dark:text-slate-500">Recency</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {match.confidence.recency}/20
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-400 dark:text-slate-500">Similarity</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {match.confidence.similarity}/20
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-400 dark:text-slate-500">Project</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {match.confidence.projectMatch}/10
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-400 dark:text-slate-500">Toolchain</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {match.confidence.toolchainMatch}/10
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Learn New Fix Form */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Learn New Fix</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Store an error-to-fix pair via <code className="text-slate-700 dark:text-slate-300">brain shoelace learn</code>. Risk level is classified automatically.
            </p>
          </div>

          <form onSubmit={handleLearnSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="learn-error-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Error text (leave blank to use active stderr trace)
              </label>
              <textarea
                id="learn-error-input"
                rows={3}
                value={learnErrorText}
                onChange={(e) => setLearnErrorText(e.target.value)}
                placeholder="e.g. error[E0433]: failed to resolve: use of undeclared crate"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="learn-command-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Originating command
              </label>
              <input
                id="learn-command-input"
                type="text"
                value={learnCmdText}
                onChange={(e) => setLearnCmdText(e.target.value)}
                placeholder="cargo build"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="learn-fix-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Fix command <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                {previewRisk && renderRiskLabel(previewRisk)}
              </div>
              <input
                id="learn-fix-input"
                type="text"
                value={learnFixText}
                onChange={(e) => {
                  setLearnFixText(e.target.value);
                  if (learnValidationError) setLearnValidationError(null);
                }}
                placeholder="e.g. cargo update && cargo build --locked"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            {learnValidationError && (
              <p
                role="alert"
                className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2"
              >
                {learnValidationError}
              </p>
            )}

            {learnSuccessMessage && (
              <p
                role="status"
                className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                {learnSuccessMessage}
              </p>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Save Fix to Shoelace
            </button>
          </form>
        </section>
      </div>

      {/* Shoelace Memory Table + Playbooks */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Shoelace Memory Store &amp; Playbooks
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Persisted in browser storage (mirrors{' '}
                <code className="text-slate-700 dark:text-slate-300">~/.local/share/brain/shoelace.db</code>). Export or merge team YAML/JSON playbooks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPlaybookModalTab('export')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export Playbook
              </button>
              <button
                type="button"
                onClick={() => setPlaybookModalTab('import')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Import Playbook
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <label htmlFor="shoelace-search" className="sr-only">
                  Filter memory records
                </label>
                <input
                  id="shoelace-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search errors or fixes..."
                  className="h-9 pl-9 pr-3 w-56 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div
                className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                role="group"
                aria-label="Filter by ecosystem"
              >
                {ecosystems.map((eco) => (
                  <button
                    key={eco}
                    type="button"
                    onClick={() => setEcosystemFilter(eco)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      ecosystemFilter === eco
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {eco === 'all' ? 'All' : eco}
                  </button>
                ))}
              </div>
            </div>

            {store.errors.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {store.errors.length === 0
                ? 'Shoelace memory is empty.'
                : 'No records match your current search or ecosystem filter.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {store.errors.length === 0
                ? 'Save a new fix above, import a team playbook, or restore the sample debugging dataset.'
                : 'Try clearing your search query or switching back to All ecosystems.'}
            </p>
            {store.errors.length === 0 && (
              <button
                type="button"
                onClick={onResetSeed}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors"
              >
                Restore Sample Dataset
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Ecosystem</th>
                  <th className="py-3 px-4">Error &amp; Saved Fix</th>
                  <th className="py-3 px-4">Risk</th>
                  <th className="py-3 px-4 text-right">Seen</th>
                  <th className="py-3 px-4 text-right">Success</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredRecords.map(({ error, fix }) => {
                  const total = fix ? fix.successCount + fix.failureCount : 0;
                  const pct = total > 0 && fix ? Math.round((fix.successCount * 100) / total) : 0;
                  return (
                    <tr
                      key={error.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        #{error.id}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {error.commandType}
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <p
                          className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate"
                          title={error.errorText}
                        >
                          {error.errorText.replace(/\n/g, ' ')}
                        </p>
                        {fix && (
                          <p
                            className="font-mono text-xs text-blue-700 dark:text-blue-400 mt-0.5 truncate"
                            title={fix.fixText}
                          >
                            → {fix.fixText}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {fix ? (
                          renderRiskLabel(fix.riskLevel)
                        ) : (
                          <span className="text-xs text-slate-400">Unmapped</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {error.seenCount}x
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {fix ? `${pct}% (${fix.successCount}/${total})` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {fix && (
                            <button
                              type="button"
                              onClick={() => openApplyModal(fix, error)}
                              aria-label={`Apply fix for error #${error.id}`}
                              className="px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-md transition-colors"
                            >
                              Apply
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onForgetError(error.id)}
                            aria-label={`Forget error #${error.id}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md transition-colors"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Playbook Export / Import Modal */}
      {playbookModalTab && (
        <PlaybookModal
          initialTab={playbookModalTab}
          store={store}
          onImportPlaybook={onImportPlaybook}
          onClose={() => setPlaybookModalTab(null)}
        />
      )}

      {/* Risk-Gated Fix Application Modal */}
      {applyModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="apply-modal-title"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h3
                  id="apply-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {applyModal.fix.riskLevel === 'high'
                    ? 'High-Risk Operation Verification'
                    : applyModal.fix.riskLevel === 'caution'
                      ? 'System State Modification Check'
                      : 'Apply Safe Fix'}
                </h3>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>Error #{applyModal.error.id}</span>
                  <span aria-hidden="true">·</span>
                  {renderRiskLabel(applyModal.fix.riskLevel)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApplyModal(null)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-lg bg-slate-950 text-slate-100 p-3 font-mono text-xs break-all border border-slate-800">
              {applyModal.fix.fixText}
            </div>

            <form onSubmit={handleConfirmApply} className="space-y-4">
              {applyModal.fix.riskLevel === 'high' && (
                <div className="space-y-3">
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-3">
                    High-risk commands can cause data loss or overwrite repository history. Mirroring{' '}
                    <code>_brain_shoelace_apply_by_id</code>, both confirmation fields are required.
                  </p>
                  <div>
                    <label
                      htmlFor="confirm-yes-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Type <code className="text-red-700 dark:text-red-400">yes</code> to confirm
                    </label>
                    <input
                      id="confirm-yes-input"
                      type="text"
                      value={confirmWord}
                      onChange={(e) => {
                        setConfirmWord(e.target.value);
                        setModalError(null);
                      }}
                      className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="confirm-exact-cmd-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Type the exact fix command to proceed
                    </label>
                    <input
                      id="confirm-exact-cmd-input"
                      type="text"
                      value={confirmExactCmd}
                      onChange={(e) => {
                        setConfirmExactCmd(e.target.value);
                        setModalError(null);
                      }}
                      placeholder={applyModal.fix.fixText}
                      className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </div>
              )}

              {applyModal.fix.riskLevel === 'caution' && (
                <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg p-3">
                  This command installs packages or modifies system permissions. Confirm before executing.
                </p>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Simulated execution result
                </span>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSimulateOutcome('success')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                      simulateOutcome === 'success'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Exit 0 (Success)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimulateOutcome('failure')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                      simulateOutcome === 'failure'
                        ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Exit 1 (Fail)
                  </button>
                </div>
              </div>

              {modalError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2"
                >
                  {modalError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setApplyModal(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 text-xs font-medium text-white rounded-lg transition-colors ${
                    applyModal.fix.riskLevel === 'high'
                      ? 'bg-red-700 hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500'
                      : 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500'
                  }`}
                >
                  Execute &amp; Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
