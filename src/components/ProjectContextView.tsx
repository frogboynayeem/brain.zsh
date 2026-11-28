import React, { useMemo, useState } from 'react';
import { Check, Copy, Database, Play, Trash2, Webhook } from 'lucide-react';
import {
  buildHookEnvelope,
  CustomHookConfig,
  serializeHookPayload,
} from '../engine/customHooks';
import {
  detectProject,
  ProjectCacheEntry,
  WorkspacePreset,
} from '../engine/projectDetect';

interface ProjectContextViewProps {
  activePreset: WorkspacePreset;
  hookConfig: CustomHookConfig;
  projectCache: ProjectCacheEntry[];
  lastCommand: string;
  lastExit: number;
  lastStderr: string;
  onChangeHookConfig: (next: CustomHookConfig) => void;
  onCacheDetected: (entry: ProjectCacheEntry) => void;
  onClearCache: () => void;
}

const MANIFEST_FILES = [
  'Cargo.toml',
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'go.mod',
  'docker-compose.yml',
  'Dockerfile',
  '.git',
];

const HOOK_PRESETS = [
  { label: 'Local notify script', cmd: '~/.config/brain/hooks/context-notify.sh' },
  { label: 'Ticket logger (jq)', cmd: 'jq -c . >> ~/.local/share/brain/events.jsonl' },
  { label: 'Webhook relay', cmd: 'curl -fsSL -X POST -H "Content-Type: application/json" -d @- https://hooks.internal/triage' },
];

export const ProjectContextView: React.FC<ProjectContextViewProps> = ({
  activePreset,
  hookConfig,
  projectCache,
  lastCommand,
  lastExit,
  lastStderr,
  onChangeHookConfig,
  onCacheDetected,
  onClearCache,
}) => {
  const [customPath, setCustomPath] = useState(activePreset.cwd);
  const [selectedFiles, setSelectedFiles] = useState<string[]>(
    activePreset.files
      .filter((f) => MANIFEST_FILES.includes(f))
      .concat(activePreset.gitRepo ? ['.git'] : [])
  );
  const [manifestBody, setManifestBody] = useState(activePreset.manifestContent);
  const [hookNote, setHookNote] = useState('Investigate failing build before opening PR');
  const [copied, setCopied] = useState(false);
  const [dispatchLog, setDispatchLog] = useState<string | null>(null);

  const toggleFile = (file: string) => {
    setSelectedFiles((prev) =>
      prev.includes(file) ? prev.filter((f) => f !== file) : [...prev, file]
    );
  };

  const detected = useMemo(
    () => detectProject(selectedFiles, manifestBody, selectedFiles.includes('.git')),
    [selectedFiles, manifestBody]
  );

  const hookEnvelope = useMemo(
    () =>
      buildHookEnvelope({
        project: detected,
        cwd: customPath.trim() || activePreset.cwd,
        gitRepo: selectedFiles.includes('.git') || activePreset.gitRepo,
        gitBranch: activePreset.gitBranch || 'main',
        gitDirty: activePreset.gitDirty,
        recentCommits: activePreset.recentCommits,
        lastCommand: lastCommand || activePreset.sampleCommand,
        lastExit,
        files: Array.from(new Set([...selectedFiles, ...activePreset.files])),
        stderr: lastStderr || activePreset.sampleStderr,
        note: hookNote,
        includeStderr: hookConfig.passStderr,
      }),
    [detected, customPath, selectedFiles, activePreset, lastCommand, lastExit, lastStderr, hookNote, hookConfig.passStderr]
  );

  const serializedPayload = useMemo(
    () => serializeHookPayload(hookEnvelope, hookConfig.payloadFormat),
    [hookEnvelope, hookConfig.payloadFormat]
  );

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(serializedPayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleTestHook = () => {
    if (!hookConfig.enabled || !hookConfig.command.trim()) {
      setDispatchLog('Hook is disabled — enable BRAIN_HOOK_CMD above to test stdin dispatch.');
      return;
    }
    const bytes = new TextEncoder().encode(serializedPayload).length;
    setDispatchLog(
      `Simulated stdin pipe: ${bytes} bytes (${hookConfig.payloadFormat.toUpperCase()}) -> ${hookConfig.command.trim()} (timeout ${hookConfig.timeoutSec}s, exit 0)`
    );
  };

  const handleCacheCurrent = () => {
    onCacheDetected({
      cwd: customPath.trim() || activePreset.cwd,
      type: detected.type,
      subtype: detected.subtype,
      run: detected.run,
      test: detected.test,
      build: detected.build,
      cachedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: core/detect.sh Manifest Simulator */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Project Detection Engine
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mirrors <code className="text-slate-700 dark:text-slate-300">core/detect.sh</code> and{' '}
              <code className="text-slate-700 dark:text-slate-300">_brain_project_detect</code> walk-up manifest matching.
            </p>
          </div>

          <div>
            <label
              htmlFor="detect-cwd-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Directory path
            </label>
            <input
              id="detect-cwd-input"
              type="text"
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Present project markers
            </span>
            <div className="flex flex-wrap gap-2">
              {MANIFEST_FILES.map((file) => {
                const active = selectedFiles.includes(file);
                return (
                  <button
                    key={file}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleFile(file)}
                    className={`px-3 py-1.5 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {file}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="manifest-content-textarea"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Manifest content (detects workspace, next, vite, nest, fastapi, django)
            </label>
            <textarea
              id="manifest-content-textarea"
              rows={4}
              value={manifestBody}
              onChange={(e) => setManifestBody(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Resolved signature</p>
                <p
                  className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100"
                  data-testid="detected-project-label"
                >
                  {detected.label}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCacheCurrent}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                Save to Cache
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs pt-2">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="block text-slate-500 dark:text-slate-400">Run</span>
                <span className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                  {detected.run || '—'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="block text-slate-500 dark:text-slate-400">Test</span>
                <span className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                  {detected.test || '—'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="block text-slate-500 dark:text-slate-400">Build</span>
                <span className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                  {detected.build || '—'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Custom External Command Hook Builder (Zero hardcoded AI) */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Webhook className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Custom External Hook
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pipes structured context from <code className="text-slate-700 dark:text-slate-300">brain hook [note]</code> to any local script or CLI on stdin. No built-in AI dependencies.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hookConfig.enabled}
              aria-label="Enable custom external hook"
              onClick={() =>
                onChangeHookConfig({ ...hookConfig, enabled: !hookConfig.enabled })
              }
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                hookConfig.enabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              {hookConfig.enabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="hook-cmd-input"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  BRAIN_HOOK_CMD
                </label>
                <div className="flex flex-wrap items-center gap-1">
                  {HOOK_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        onChangeHookConfig({ ...hookConfig, enabled: true, command: preset.cmd })
                      }
                      className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline px-1"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="hook-cmd-input"
                type="text"
                value={hookConfig.command}
                onChange={(e) =>
                  onChangeHookConfig({ ...hookConfig, command: e.target.value })
                }
                placeholder="~/.config/brain/hooks/context-notify.sh"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payload format
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => onChangeHookConfig({ ...hookConfig, payloadFormat: 'json' })}
                    className={`px-2 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                      hookConfig.payloadFormat === 'json'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeHookConfig({ ...hookConfig, payloadFormat: 'bracketed' })}
                    className={`px-2 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                      hookConfig.payloadFormat === 'bracketed'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Bracketed
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="hook-timeout-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap"
                >
                  Timeout (sec)
                </label>
                <input
                  id="hook-timeout-input"
                  type="number"
                  min={1}
                  max={120}
                  value={hookConfig.timeoutSec}
                  onChange={(e) =>
                    onChangeHookConfig({
                      ...hookConfig,
                      timeoutSec: Math.max(1, Math.min(120, Number(e.target.value) || 10)),
                    })
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap">
                  Include stderr
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hookConfig.passStderr}
                  onClick={() =>
                    onChangeHookConfig({ ...hookConfig, passStderr: !hookConfig.passStderr })
                  }
                  className={`w-full h-9 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    hookConfig.passStderr
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {hookConfig.passStderr ? 'Attached on stdin' : 'Omitted'}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="hook-note-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Optional operator note (<code className="text-slate-600 dark:text-slate-400">brain hook &quot;...&quot;</code>)
              </label>
              <input
                id="hook-note-input"
                type="text"
                value={hookNote}
                onChange={(e) => setHookNote(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Generated stdin payload preview
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTestHook}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap"
                >
                  <Play className="w-3 h-3" aria-hidden="true" />
                  Test Dispatch
                </button>
                <button
                  type="button"
                  onClick={handleCopyPayload}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {dispatchLog && (
              <p
                role="status"
                data-testid="hook-dispatch-log"
                className="text-xs font-mono text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2"
              >
                {dispatchLog}
              </p>
            )}

            <div className="rounded-lg bg-slate-950 border border-slate-800 text-slate-100 p-4 font-mono text-xs leading-relaxed space-y-2 max-h-64 overflow-auto">
              <p className="text-sky-300">
                $ brain hook {hookNote ? `"${hookNote}"` : ''} # pipes to{' '}
                {hookConfig.enabled && hookConfig.command ? hookConfig.command : '(disabled)'}
              </p>
              <pre data-testid="hook-payload-preview" className="whitespace-pre-wrap break-words text-slate-300">
                {serializedPayload}
              </pre>
            </div>
          </div>
        </section>
      </div>

      {/* Persistent Project Cache table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Persistent Project Cache
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mirrors <code className="text-slate-700 dark:text-slate-300">~/.cache/brain/projects</code> — zero directory re-scan across terminal restarts.
            </p>
          </div>
          {projectCache.length > 0 && (
            <button
              type="button"
              onClick={onClearCache}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Clear Cache (brain cache)
            </button>
          )}
        </div>

        {projectCache.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Project cache is empty. Click <strong className="text-slate-800 dark:text-slate-200">Save to Cache</strong> above or run{' '}
            <code className="text-slate-700 dark:text-slate-300">brain</code> in the console.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Directory</th>
                  <th className="py-3 px-4">Detected</th>
                  <th className="py-3 px-4">Run</th>
                  <th className="py-3 px-4">Test</th>
                  <th className="py-3 px-4">Build</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-xs">
                {projectCache.map((entry) => (
                  <tr
                    key={entry.cwd}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4 text-slate-900 dark:text-slate-100">{entry.cwd}</td>
                    <td className="py-3 px-4 text-blue-700 dark:text-blue-400">
                      {entry.type}:{entry.subtype}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{entry.run || '—'}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{entry.test || '—'}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{entry.build || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
