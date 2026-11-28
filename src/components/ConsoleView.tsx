import React, { useRef, useState } from 'react';
import { ArrowRight, Play, RotateCcw, Terminal as TerminalIcon } from 'lucide-react';
import { CustomHookConfig } from '../engine/customHooks';
import { TerminalLine } from '../engine/dispatcher';
import { DetectedProject, WorkspacePreset, WORKSPACE_PRESETS } from '../engine/projectDetect';

interface ConsoleViewProps {
  activePreset: WorkspacePreset;
  detectedProject: DetectedProject;
  hookConfig: CustomHookConfig;
  autonomousThreshold: number;
  consecutiveFailures: number;
  terminalLines: TerminalLine[];
  commandHistory: string[];
  onSelectPreset: (presetId: string) => void;
  onRunCommand: (cmd: string) => void;
  onClearTerminal: () => void;
}

const QUICK_COMMANDS = [
  { label: 'brain', cmd: 'brain' },
  { label: 'brain fix', cmd: 'brain fix' },
  { label: 'brain why', cmd: 'brain why' },
  { label: 'brain shoelace stats', cmd: 'brain shoelace stats' },
  { label: 'brain shoelace export yaml', cmd: 'brain shoelace export yaml' },
  { label: 'brain hook', cmd: 'brain hook triage last failure' },
  { label: 'brain doctor', cmd: 'brain doctor' },
  { label: 'Simulate fail', cmd: 'fail' },
];

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  activePreset,
  detectedProject,
  hookConfig,
  autonomousThreshold,
  consecutiveFailures,
  terminalLines,
  commandHistory,
  onSelectPreset,
  onRunCommand,
  onClearTerminal,
}) => {
  const [input, setInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);

  const submitCommand = (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    onRunCommand(trimmed);
    setInput('');
    setHistoryIndex(null);
    requestAnimationFrame(() => {
      if (outputRef.current) {
        outputRef.current.scrollTop = outputRef.current.scrollHeight;
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCommand(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && commandHistory.length > 0) {
      e.preventDefault();
      const nextIdx =
        historyIndex === null ? commandHistory.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setInput(commandHistory[nextIdx]);
    } else if (e.key === 'ArrowDown' && historyIndex !== null) {
      e.preventDefault();
      const nextIdx = historyIndex + 1;
      if (nextIdx >= commandHistory.length) {
        setHistoryIndex(null);
        setInput('');
      } else {
        setHistoryIndex(nextIdx);
        setInput(commandHistory[nextIdx]);
      }
    }
  };

  const toneClass = (tone: TerminalLine['tone']): string => {
    switch (tone) {
      case 'prompt':
        return 'text-sky-300 font-medium mt-2 first:mt-0';
      case 'accent':
        return 'text-cyan-300 font-semibold';
      case 'success':
        return 'text-emerald-300';
      case 'warn':
        return 'text-amber-300';
      case 'error':
        return 'text-rose-300';
      case 'muted':
        return 'text-slate-400';
      default:
        return 'text-slate-100';
    }
  };

  const hookSummary =
    hookConfig.enabled && hookConfig.command.trim()
      ? `${hookConfig.payloadFormat} · ${hookConfig.command.trim().split('/').pop()}`
      : 'disabled';

  return (
    <div className="space-y-6">
      {/* Workspace context bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Command Dispatcher
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <span className="font-mono text-slate-700 dark:text-slate-200">{activePreset.cwd}</span>
            <span aria-hidden="true">·</span>
            <span>Mode: {detectedProject.type === 'global' ? 'Global' : detectedProject.label}</span>
            {activePreset.gitRepo && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {activePreset.gitBranch}
                  {activePreset.gitDirty > 0 ? ` ±${activePreset.gitDirty}` : ' clean'}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Consecutive failures: {consecutiveFailures}/{autonomousThreshold}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <label
            htmlFor="workspace-preset-select"
            className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
          >
            Active workspace
          </label>
          <select
            id="workspace-preset-select"
            value={activePreset.id}
            onChange={(e) => onSelectPreset(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            {WORKSPACE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Main split: Interactive Terminal + Contextual Mode Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Terminal Emulator */}
        <section
          aria-label="Interactive brain.zsh terminal"
          className="lg:col-span-8 bg-slate-900 dark:bg-slate-950 border border-slate-800 rounded-xl flex flex-col overflow-hidden h-[460px] lg:h-auto lg:min-h-[520px] lg:max-h-[620px]"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-950/60 dark:bg-slate-900/60 shrink-0">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <TerminalIcon className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <span>zsh · brain.zsh dispatcher</span>
            </div>
            <button
              type="button"
              onClick={onClearTerminal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Clear output
            </button>
          </div>

          <div
            ref={outputRef}
            data-testid="terminal-output"
            className="flex-1 min-h-0 overflow-y-auto p-4 font-mono text-[13px] leading-relaxed space-y-1"
          >
            {terminalLines.length === 0 ? (
              <p className="text-slate-400">
                Terminal cleared. Run <span className="text-sky-300">brain help</span> or pick a command below.
              </p>
            ) : (
              terminalLines.map((line) => (
                <pre
                  key={line.id}
                  className={`whitespace-pre-wrap break-words font-mono ${toneClass(line.tone)}`}
                >
                  {line.text}
                </pre>
              ))
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-slate-800 bg-slate-950/80 dark:bg-slate-900/80 px-4 py-3 flex items-center gap-3 shrink-0"
          >
            <label htmlFor="brain-cli-input" className="sr-only">
              Enter a brain.zsh command
            </label>
            <span className="font-mono text-sm text-sky-400 select-none shrink-0" aria-hidden="true">
              ❯
            </span>
            <input
              id="brain-cli-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type brain, brain fix, brain why, brain hook, or brain shoelace export yaml..."
              autoComplete="off"
              className="flex-1 bg-transparent text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Run
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>
        </section>

        {/* Right panel: Quick commands & Detected Project Mode */}
        <aside className="lg:col-span-4 flex flex-col gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {detectedProject.type === 'global' ? 'Global Mode Shortcuts' : 'Project Mode Actions'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Mirror of the lazy-loaded key menu from <code className="text-slate-700 dark:text-slate-300">brain()</code>.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {detectedProject.run && (
                <button
                  type="button"
                  onClick={() => submitCommand('brain run')}
                  className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-md px-2 -mx-2 transition-colors"
                >
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Run project</span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[165px]">
                    {detectedProject.run}
                  </span>
                </button>
              )}
              {detectedProject.test && (
                <button
                  type="button"
                  onClick={() => submitCommand('brain test')}
                  className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-md px-2 -mx-2 transition-colors"
                >
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Test suite</span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[165px]">
                    {detectedProject.test}
                  </span>
                </button>
              )}
              {detectedProject.build && (
                <button
                  type="button"
                  onClick={() => submitCommand('brain build')}
                  className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-md px-2 -mx-2 transition-colors"
                >
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Build artifact</span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[165px]">
                    {detectedProject.build}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => submitCommand('brain git')}
                className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-md px-2 -mx-2 transition-colors"
              >
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Git summary</span>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">lazygit / git</span>
              </button>
              <button
                type="button"
                onClick={() => submitCommand('brain hook')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-md px-2 -mx-2 transition-colors"
              >
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                  Custom hook
                </span>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate min-w-0">
                  {hookSummary}
                </span>
              </button>
              <button
                type="button"
                onClick={() => submitCommand('brain fix')}
                className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-md px-2 -mx-2 transition-colors"
              >
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Parse last stderr</span>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Shoelace recall</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Quick Commands</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Click any command to execute it in the dispatcher above.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {QUICK_COMMANDS.map((q) => (
                <button
                  key={q.cmd}
                  type="button"
                  onClick={() => submitCommand(q.cmd)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3 h-3 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
