import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  Play,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  XCircle,
} from 'lucide-react';
import {
  auditFixCommand,
  compareNormalizationTraces,
  NormalizationSegment,
} from '../engine/auditor';

const TRACE_PRESETS = [
  {
    label: 'Cross-Machine Rust',
    a: `\u001b[31merror[E0308]\u001b[0m: mismatched types at /home/alice/api/src/router.rs:42:18\nrequest_id=550e8400-e29b-41d4-a716-446655440000 host 192.168.1.14 port 8080`,
    b: `error[E0308]: mismatched types at /home/bob/work/src/router.rs:119:4\nrequest_id=9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d host 10.0.4.22 port 9091`,
  },
  {
    label: 'Timestamps & PIDs',
    a: `2026-11-28T09:12:04Z ERROR pid 41289 failed to bind /tmp/sock-a91f2b3c (v2.4.1)`,
    b: `2026-11-28T14:55:19Z ERROR pid 88301 failed to bind /tmp/sock-f02e881a (v2.5.0-rc1)`,
  },
  {
    label: 'Divergent Errors',
    a: `ModuleNotFoundError: No module named 'uvicorn' in /home/dev/app/main.py line 19`,
    b: `Error: listen EADDRINUSE: address already in use 0.0.0.0:3000`,
  },
];

const AUDIT_PRESETS = [
  { label: 'Safe Cargo', cmd: 'cargo check --message-format=short' },
  { label: 'Caution Sudo', cmd: 'sudo apt install libssl-dev' },
  { label: 'Shell Injection', cmd: 'cargo build && $(rm -rf /var/lib/data)' },
  { label: 'Git Hard Reset', cmd: 'git reset --hard origin/main' },
];

export const LabsAuditorView: React.FC = () => {
  const [traceA, setTraceA] = useState(TRACE_PRESETS[0].a);
  const [traceB, setTraceB] = useState(TRACE_PRESETS[0].b);

  const [candidateCmd, setCandidateCmd] = useState('cargo check --message-format=short');
  const [dryRunExecuted, setDryRunExecuted] = useState(false);

  const diffReport = useMemo(() => compareNormalizationTraces(traceA, traceB), [traceA, traceB]);
  const auditReport = useMemo(() => auditFixCommand(candidateCmd), [candidateCmd]);

  const renderSegments = (segments: NormalizationSegment[]) => {
    if (segments.length === 0) {
      return <span className="text-slate-400 dark:text-slate-500">(empty trace)</span>;
    }
    return segments.map((seg, idx) =>
      seg.replaced ? (
        <mark
          key={idx}
          className="bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 px-1 rounded font-semibold"
        >
          {seg.text}
        </mark>
      ) : (
        <span key={idx}>{seg.text}</span>
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Side-by-Side Normalization Diff Lab */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <GitCompare className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Normalization Diff Lab
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare two raw stderr traces from different machines or runs to verify Shoelace&apos;s 18 volatile-token stripping rules and SHA-256 signature collision.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {TRACE_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setTraceA(p.a);
                  setTraceB(p.b);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Verdict Banner */}
        <div
          data-testid="normalization-verdict"
          className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs ${
            diffReport.verdict === 'exact_collision'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
              : diffReport.verdict === 'fuzzy_collision'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {diffReport.verdict === 'exact_collision' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Exact SHA-256 Collision — both traces map to the same Shoelace error record</span>
              </>
            ) : diffReport.verdict === 'fuzzy_collision' ? (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                <span>Fuzzy Signature Collision — matched via lenient fallback normalization</span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                <span>Divergent Signatures — traces represent distinct error patterns</span>
              </>
            )}
          </div>
          <span className="font-mono text-[11px] tabular-nums whitespace-nowrap">
            A: {diffReport.sigExactA.slice(0, 12)} · B: {diffReport.sigExactB.slice(0, 12)}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Trace A */}
          <div className="space-y-3">
            <label htmlFor="lab-trace-a" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Trace A (e.g. Alice&apos;s workstation)
            </label>
            <textarea
              id="lab-trace-a"
              rows={3}
              value={traceA}
              onChange={(e) => setTraceA(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Normalized Exact Output</span>
                <span className="font-mono">SHA-256: {diffReport.sigExactA.slice(0, 16)}</span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-3 font-mono text-xs text-slate-800 dark:text-slate-200 break-all leading-relaxed">
                {renderSegments(diffReport.segmentsA)}
              </div>
              {diffReport.hitsA.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Stripped:{' '}
                  {diffReport.hitsA.map((h) => `${h.rule} (${h.count}x)`).join(' · ')}
                </p>
              )}
            </div>
          </div>

          {/* Trace B */}
          <div className="space-y-3">
            <label htmlFor="lab-trace-b" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Trace B (e.g. Bob&apos;s CI runner)
            </label>
            <textarea
              id="lab-trace-b"
              rows={3}
              value={traceB}
              onChange={(e) => setTraceB(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Normalized Exact Output</span>
                <span className="font-mono">SHA-256: {diffReport.sigExactB.slice(0, 16)}</span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-3 font-mono text-xs text-slate-800 dark:text-slate-200 break-all leading-relaxed">
                {renderSegments(diffReport.segmentsB)}
              </div>
              {diffReport.hitsB.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Stripped:{' '}
                  {diffReport.hitsB.map((h) => `${h.rule} (${h.count}x)`).join(' · ')}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Argv Safety Auditor & Command Dry-Run Simulator */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <TerminalSquare className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Argv Safety Auditor &amp; Dry-Run Simulator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Inspects how <code className="text-slate-700 dark:text-slate-300">_brain_shoelace_apply_by_id</code> tokenizes commands via Zsh <code className="text-slate-700 dark:text-slate-300">(z)</code> without <code className="text-slate-700 dark:text-slate-300">eval</code>, flagging command substitutions and destructive flags.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {AUDIT_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setCandidateCmd(p.cmd);
                  setDryRunExecuted(false);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <label htmlFor="auditor-cmd-input" className="sr-only">
              Candidate fix command to audit
            </label>
            <input
              id="auditor-cmd-input"
              type="text"
              value={candidateCmd}
              onChange={(e) => {
                setCandidateCmd(e.target.value);
                setDryRunExecuted(false);
              }}
              placeholder="Enter any candidate shell fix command..."
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <button
            type="button"
            onClick={() => setDryRunExecuted(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Run Dry-Run Trace
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Argv Vector + Dry-Run Output */}
          <div className="lg:col-span-6 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Safe Non-Expanding Argv Vector
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {auditReport.argv.length} token(s)
                </span>
              </div>
              <div
                data-testid="auditor-argv-list"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex flex-wrap gap-2 font-mono text-xs"
              >
                {auditReport.argv.length === 0 ? (
                  <span className="text-slate-400">No tokens</span>
                ) : (
                  auditReport.argv.map((tok, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                    >
                      <span className="text-[10px] text-slate-400">[{i}]</span>
                      <span>{tok}</span>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-1.5 font-mono text-xs">
              <p className="text-sky-300 font-semibold">
                {dryRunExecuted ? 'Dry-Run Execution Trace (Zero Side Effects)' : 'Pre-Flight Gate Preview'}
              </p>
              {auditReport.dryRunTrace.map((line, i) => (
                <p key={i} className="text-slate-300 break-all">
                  {line}
                </p>
              ))}
            </div>
          </div>

          {/* Right: Matched Risk & Injection Rules */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Security Audit Verdict
              </span>
              <span
                data-testid="auditor-risk-level"
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  auditReport.riskLevel === 'high'
                    ? 'text-red-700 dark:text-red-400'
                    : auditReport.riskLevel === 'caution'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {auditReport.riskLevel === 'high' ? (
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                ) : auditReport.riskLevel === 'caution' ? (
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                )}
                {auditReport.confirmationTier}
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {auditReport.rules.map((rule) => (
                <div key={rule.code} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {rule.label}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-medium ${
                        rule.severity === 'high'
                          ? 'text-red-700 dark:text-red-400'
                          : rule.severity === 'caution'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {rule.code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{rule.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
