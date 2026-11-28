import React, { useMemo, useState } from 'react';
import { BarChart3, TrendingDown } from 'lucide-react';
import { computeStats, MatchType, ShoelaceStore } from '../engine/shoelace';

interface AnalyticsViewProps {
  store: ShoelaceStore;
}

function simulateConfidenceAtDay(params: {
  day: number;
  successes: number;
  failures: number;
  matchType: MatchType;
  sameProject: boolean;
  sameToolchain: boolean;
}): {
  total: number;
  successRate: number;
  recency: number;
  similarity: number;
  projectMatch: number;
  toolchainMatch: number;
} {
  const totalAttempts = params.successes + params.failures;
  let successRate = 0;
  if (totalAttempts > 0) {
    const ratio = params.successes / totalAttempts;
    const scale = Math.min(1, Math.log(totalAttempts + 1) / Math.log(101));
    successRate = Math.round(ratio * 40 * scale);
  }
  const recency = Math.max(0, Math.round(20 * Math.exp(-params.day / 30)));
  const similarity = params.matchType === 'exact' ? 20 : 12;
  const projectMatch = params.sameProject ? 10 : 0;
  const toolchainMatch = params.sameToolchain ? 10 : 0;

  return {
    total: Math.min(100, successRate + recency + similarity + projectMatch + toolchainMatch),
    successRate,
    recency,
    similarity,
    projectMatch,
    toolchainMatch,
  };
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ store }) => {
  const stats = useMemo(() => computeStats(store), [store]);

  const [simDays, setSimDays] = useState(7);
  const [simSuccesses, setSimSuccesses] = useState(8);
  const [simFailures, setSimFailures] = useState(1);
  const [simMatchType, setSimMatchType] = useState<MatchType>('exact');
  const [simSameProject, setSimSameProject] = useState(true);
  const [simSameToolchain, setSimSameToolchain] = useState(true);

  const riskCounts = useMemo(() => {
    const counts = { safe: 0, caution: 0, high: 0 };
    store.fixes.forEach((f) => {
      counts[f.riskLevel] = (counts[f.riskLevel] || 0) + 1;
    });
    return counts;
  }, [store.fixes]);

  const maxEcoCount = useMemo(
    () => Math.max(1, ...stats.topEcosystems.map((e) => e.count)),
    [stats.topEcosystems]
  );

  // Build 60-day curve points for SVG
  const curvePoints = useMemo(() => {
    const pts: Array<{ day: number; score: number }> = [];
    for (let d = 0; d <= 60; d += 3) {
      const res = simulateConfidenceAtDay({
        day: d,
        successes: simSuccesses,
        failures: simFailures,
        matchType: simMatchType,
        sameProject: simSameProject,
        sameToolchain: simSameToolchain,
      });
      pts.push({ day: d, score: res.total });
    }
    return pts;
  }, [simSuccesses, simFailures, simMatchType, simSameProject, simSameToolchain]);

  const currentPoint = useMemo(
    () =>
      simulateConfidenceAtDay({
        day: simDays,
        successes: simSuccesses,
        failures: simFailures,
        matchType: simMatchType,
        sameProject: simSameProject,
        sameToolchain: simSameToolchain,
      }),
    [simDays, simSuccesses, simFailures, simMatchType, simSameProject, simSameToolchain]
  );

  // SVG coordinate helpers (viewBox 0 0 600 220)
  const chartLeft = 42;
  const chartRight = 580;
  const chartTop = 18;
  const chartBottom = 186;
  const xForDay = (day: number) => chartLeft + (day / 60) * (chartRight - chartLeft);
  const yForScore = (score: number) => chartBottom - (score / 100) * (chartBottom - chartTop);

  const polylineStr = curvePoints
    .map((p) => `${xForDay(p.day).toFixed(1)},${yForScore(p.score).toFixed(1)}`)
    .join(' ');
  const areaStr = `${xForDay(0)},${chartBottom} ${polylineStr} ${xForDay(60)},${chartBottom}`;

  return (
    <div className="space-y-6">
      {/* Top 4-metric KPI strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Indexed Error Patterns</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.uniqueErrors}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.totalOccurrences} captured occurrences
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Verified Fix Success Rate</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.overallSuccessRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.fixSuccesses} passed · {stats.fixFailures} failed
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Risk Gate Distribution</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {riskCounts.safe}/{riskCounts.caution}/{riskCounts.high}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Safe · Caution · High risk
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Session Resolution</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.sessionsResolved}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.sessionsAbandoned} abandoned sessions
          </p>
        </div>
      </section>

      {/* Interactive 60-Day Confidence Decay Simulator */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              60-Day Confidence Decay Simulator
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Visualizes Shoelace&apos;s exact 5-factor scoring formula including exponential recency decay (<code className="text-slate-700 dark:text-slate-300">20 * exp(-days / 30)</code>).
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">Confidence at Day {simDays}</p>
            <p
              data-testid="analytics-sim-score"
              className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400"
            >
              {currentPoint.total}%
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* SVG Plot */}
          <div className="lg:col-span-8 space-y-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 p-3">
              <svg
                viewBox="0 0 600 220"
                className="w-full h-56"
                role="img"
                aria-label="Shoelace 60-day confidence decay chart"
              >
                {/* Horizontal gridlines */}
                {[0, 25, 50, 75, 100].map((val) => {
                  const y = yForScore(val);
                  return (
                    <g key={val}>
                      <line
                        x1={chartLeft}
                        y1={y}
                        x2={chartRight}
                        y2={y}
                        className="stroke-slate-200 dark:stroke-slate-800"
                        strokeWidth="1"
                      />
                      <text
                        x={chartLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                      >
                        {val}%
                      </text>
                    </g>
                  );
                })}

                {/* X-axis labels */}
                {[0, 15, 30, 45, 60].map((day) => (
                  <text
                    key={day}
                    x={xForDay(day)}
                    y={208}
                    textAnchor="middle"
                    className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                  >
                    Day {day}
                  </text>
                ))}

                {/* Shaded area under curve */}
                <polygon
                  points={areaStr}
                  className="fill-blue-600/10 dark:fill-blue-500/15"
                />

                {/* Decay curve */}
                <polyline
                  fill="none"
                  points={polylineStr}
                  className="stroke-blue-700 dark:stroke-blue-400"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Active day cursor */}
                <line
                  x1={xForDay(simDays)}
                  y1={chartTop}
                  x2={xForDay(simDays)}
                  y2={chartBottom}
                  className="stroke-slate-400 dark:stroke-slate-500"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <circle
                  cx={xForDay(simDays)}
                  cy={yForScore(currentPoint.total)}
                  r="5"
                  className="fill-blue-700 dark:fill-blue-400 stroke-white dark:stroke-slate-900"
                  strokeWidth="2"
                />
              </svg>
            </div>

            {/* 5-Factor Breakdown Row */}
            <div className="grid grid-cols-5 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Success</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {currentPoint.successRate}/40
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Recency</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {currentPoint.recency}/20
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Similarity</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {currentPoint.similarity}/20
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Project</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {currentPoint.projectMatch}/10
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Toolchain</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {currentPoint.toolchainMatch}/10
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Controls */}
          <div className="lg:col-span-4 space-y-4 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="sim-days-range" className="font-medium text-slate-700 dark:text-slate-300">
                  Days since last success
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {simDays}d
                </span>
              </div>
              <input
                id="sim-days-range"
                type="range"
                min={0}
                max={60}
                value={simDays}
                onChange={(e) => setSimDays(Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="sim-succ-range" className="font-medium text-slate-700 dark:text-slate-300">
                  Historical successes
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {simSuccesses}
                </span>
              </div>
              <input
                id="sim-succ-range"
                type="range"
                min={1}
                max={50}
                value={simSuccesses}
                onChange={(e) => setSimSuccesses(Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="sim-fail-range" className="font-medium text-slate-700 dark:text-slate-300">
                  Historical failures
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {simFailures}
                </span>
              </div>
              <input
                id="sim-fail-range"
                type="range"
                min={0}
                max={10}
                value={simFailures}
                onChange={(e) => setSimFailures(Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Signature match tier
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSimMatchType('exact')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    simMatchType === 'exact'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Exact (+20)
                </button>
                <button
                  type="button"
                  onClick={() => setSimMatchType('fuzzy')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    simMatchType === 'fuzzy'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Fuzzy (+12)
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <span className="text-slate-700 dark:text-slate-300">Same project fingerprint (+10)</span>
              <button
                type="button"
                role="switch"
                aria-checked={simSameProject}
                aria-label="Toggle same project fingerprint"
                onClick={() => setSimSameProject((v) => !v)}
                className={`px-2.5 py-1 rounded-md font-medium border transition-colors ${
                  simSameProject
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                }`}
              >
                {simSameProject ? 'Matched' : 'Other'}
              </button>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-700 dark:text-slate-300">Same toolchain (+10)</span>
              <button
                type="button"
                role="switch"
                aria-checked={simSameToolchain}
                aria-label="Toggle same toolchain"
                onClick={() => setSimSameToolchain((v) => !v)}
                className={`px-2.5 py-1 rounded-md font-medium border transition-colors ${
                  simSameToolchain
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                }`}
              >
                {simSameToolchain ? 'Matched' : 'Other'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom 2-column: Ecosystem Failure Distribution & Top Recurring Fixes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              Ecosystem Distribution
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Unique indexed signatures grouped by detected toolchain.
            </p>
          </div>

          {stats.topEcosystems.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              No ecosystem data indexed yet.
            </p>
          ) : (
            <div className="space-y-3">
              {stats.topEcosystems.map((eco) => {
                const widthPct = Math.max(12, Math.round((eco.count / maxEcoCount) * 100));
                return (
                  <div key={eco.ecosystem} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {eco.ecosystem}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {eco.count} signature{eco.count === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-700 dark:bg-blue-500 rounded-full transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Highest-Frequency Recalls
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Errors prevented most frequently across projects.
            </p>
          </div>

          {store.errors.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              No errors recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {[...store.errors]
                .sort((a, b) => b.seenCount - a.seenCount)
                .slice(0, 5)
                .map((err) => {
                  const fix = store.fixes.find((f) => f.errorId === err.id);
                  return (
                    <div key={err.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                          {err.errorText.replace(/\n/g, ' ')}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {err.commandType} · {fix ? fix.fixText : 'No fix mapped'}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                        {err.seenCount}x
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
