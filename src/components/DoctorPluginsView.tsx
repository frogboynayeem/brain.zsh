import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, Plus, Puzzle, Stethoscope } from 'lucide-react';
import { CustomHookConfig, generateDotfilesConfig } from '../engine/customHooks';
import {
  BrainPluginItem,
  LayoutKey,
  resolveActiveSessionBackend,
  ToolCheckItem,
} from '../engine/workspace';

interface DoctorPluginsViewProps {
  tools: ToolCheckItem[];
  plugins: BrainPluginItem[];
  hookConfig: CustomHookConfig;
  autonomousThreshold: number;
  defaultLayout: LayoutKey;
  onChangeAutonomousThreshold: (value: number) => void;
  onChangeDefaultLayout: (layout: LayoutKey) => void;
  onToggleTool: (toolName: string) => void;
  onTogglePlugin: (pluginName: string) => void;
  onAddPlugin: (name: string, description: string) => void;
}

const INSTALL_SNIPPETS = [
  {
    id: 'curl',
    label: 'curl | bash (recommended)',
    code: 'bash <(curl -fsSL https://raw.githubusercontent.com/frogboynayeem/brain.zsh/main/install.sh)',
  },
  {
    id: 'brew',
    label: 'Homebrew',
    code: 'brew tap frogboynayeem/brain && brew install brain-zsh',
  },
  {
    id: 'manual',
    label: 'Manual .zshrc source',
    code: 'git clone https://github.com/frogboynayeem/brain.zsh.git ~/.config/terminal-os && echo \'source ~/.config/terminal-os/brain.zsh\' >> ~/.zshrc',
  },
];

export const DoctorPluginsView: React.FC<DoctorPluginsViewProps> = ({
  tools,
  plugins,
  hookConfig,
  autonomousThreshold,
  defaultLayout,
  onChangeAutonomousThreshold,
  onChangeDefaultLayout,
  onToggleTool,
  onTogglePlugin,
  onAddPlugin,
}) => {
  const [pluginName, setPluginName] = useState('');
  const [pluginDesc, setPluginDesc] = useState('');
  const [pluginError, setPluginError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Dotfiles exporter config state
  const [installDir, setInstallDir] = useState('~/.config/terminal-os');
  const [cacheFile, setCacheFile] = useState('~/.cache/brain/projects');
  const [shoelaceDb, setShoelaceDb] = useState('~/.local/share/brain/shoelace.db');
  const [dotfileTab, setDotfileTab] = useState<'zshrc' | 'config'>('zshrc');

  const availCount = tools.filter((t) => t.available).length;
  const activeSession = resolveActiveSessionBackend(tools);
  const sqliteReady = tools.find((t) => t.name === 'sqlite3')?.available ?? false;
  const hookActive = hookConfig.enabled && Boolean(hookConfig.command.trim());

  const dotfiles = useMemo(
    () =>
      generateDotfilesConfig({
        installDir: installDir.trim() || '~/.config/terminal-os',
        cacheFile: cacheFile.trim() || '~/.cache/brain/projects',
        shoelaceDb: shoelaceDb.trim() || '~/.local/share/brain/shoelace.db',
        autonomousThreshold,
        defaultLayout,
        hook: hookConfig,
        enabledPlugins: plugins.filter((p) => p.loaded).map((p) => p.name),
      }),
    [installDir, cacheFile, shoelaceDb, autonomousThreshold, defaultLayout, hookConfig, plugins]
  );

  const activeDotfileText = dotfileTab === 'zshrc' ? dotfiles.zshrcSnippet : dotfiles.configZsh;

  const handlePluginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pluginName.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    if (!cleaned) {
      setPluginError('Enter a valid plugin name (letters, numbers, hyphens).');
      return;
    }
    if (plugins.some((p) => p.name === cleaned)) {
      setPluginError(`Plugin "${cleaned}" is already registered.`);
      return;
    }
    setPluginError(null);
    onAddPlugin(
      cleaned,
      pluginDesc.trim() || `Custom Zsh hook module loaded from ~/.config/brain/plugins/${cleaned}.zsh`
    );
    setPluginName('');
    setPluginDesc('');
  };

  const handleCopy = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  const handleDownloadDotfile = () => {
    const filename = dotfileTab === 'zshrc' ? 'brain.zshrc.snippet' : 'config.zsh';
    const blob = new Blob([activeDotfileText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Live Degradation Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            System Check, Dotfiles Exporter &amp; Plugins
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Toggle any binary to test graceful fallback chains, or export a custom{' '}
            <code className="text-slate-700 dark:text-slate-300">.zshrc</code> &amp;{' '}
            <code className="text-slate-700 dark:text-slate-300">config.zsh</code> bundle.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400 font-mono">
          <span className="tabular-nums">
            Tools: <strong className="text-slate-900 dark:text-slate-100">{availCount}/{tools.length}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Hook:{' '}
            <strong className={hookActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
              {hookActive ? hookConfig.payloadFormat : 'offline'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Sessions: <strong className="text-slate-900 dark:text-slate-100">{activeSession}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Shoelace:{' '}
            <strong className={sqliteReady ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
              {sqliteReady ? 'WAL ready' : 'sqlite3 missing'}
            </strong>
          </span>
        </div>
      </section>

      {/* Custom brain.zsh Config & Dotfiles Exporter */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Custom brain.zsh Config &amp; Dotfiles Exporter
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Generates ready-to-source shell config synced with your active custom hook, loaded plugins, and autonomous threshold.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={dotfileTab === 'zshrc'}
              onClick={() => setDotfileTab('zshrc')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                dotfileTab === 'zshrc'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              .zshrc snippet
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dotfileTab === 'config'}
              onClick={() => setDotfileTab('config')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                dotfileTab === 'config'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              config.zsh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Form Controls */}
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label
                htmlFor="dotfile-install-dir"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Install directory
              </label>
              <input
                id="dotfile-install-dir"
                type="text"
                value={installDir}
                onChange={(e) => setInstallDir(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="dotfile-shoelace-db"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                BRAIN_SHOELACE_DB
              </label>
              <input
                id="dotfile-shoelace-db"
                type="text"
                value={shoelaceDb}
                onChange={(e) => setShoelaceDb(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="dotfile-cache-file"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                BRAIN_CACHE_FILE
              </label>
              <input
                id="dotfile-cache-file"
                type="text"
                value={cacheFile}
                onChange={(e) => setCacheFile(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <label
                    htmlFor="dotfile-threshold-range"
                    className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
                  >
                    Alert threshold
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {autonomousThreshold} fails
                  </span>
                </div>
                <input
                  id="dotfile-threshold-range"
                  type="range"
                  min={2}
                  max={5}
                  value={autonomousThreshold}
                  onChange={(e) => onChangeAutonomousThreshold(Number(e.target.value))}
                  className="w-full accent-blue-700"
                />
              </div>

              <div>
                <label
                  htmlFor="dotfile-default-layout"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Default layout
                </label>
                <select
                  id="dotfile-default-layout"
                  value={defaultLayout}
                  onChange={(e) => onChangeDefaultLayout(e.target.value as LayoutKey)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  <option value="dev">dev.kdl</option>
                  <option value="ops">ops.kdl</option>
                  <option value="research">research.kdl</option>
                </select>
              </div>
            </div>
          </div>

          {/* Generated Dotfile Preview */}
          <div className="lg:col-span-7 space-y-3">
            <pre
              data-testid="dotfiles-preview"
              className="rounded-lg bg-slate-950 border border-slate-800 text-slate-200 p-4 text-xs font-mono leading-relaxed overflow-x-auto min-h-[210px]"
            >
              {activeDotfileText}
            </pre>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => handleCopy('dotfiles-active', activeDotfileText)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                {copiedId === 'dotfiles-active' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy {dotfileTab === 'zshrc' ? '.zshrc' : 'config.zsh'}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadDotfile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download file
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Tool Matrix Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Binary</th>
                <th className="py-3 px-4">Subsystem</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Fallback Chain</th>
                <th className="py-3 px-4 text-right">Simulated State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {tools.map((tool) => (
                <tr
                  key={tool.name}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {tool.name}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 capitalize whitespace-nowrap">
                    {tool.category}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">{tool.purpose}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {tool.fallback}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tool.available}
                      aria-label={`Toggle ${tool.name} availability`}
                      onClick={() => onToggleTool(tool.name)}
                      className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors ${
                        tool.available
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {tool.available ? 'Installed' : 'Missing (fallback)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Plugins & Local Zsh Install */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Puzzle className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              Plugin Registry
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Scans <code className="text-slate-700 dark:text-slate-300">~/.config/brain/plugins/*.zsh</code> via{' '}
              <code className="text-slate-700 dark:text-slate-300">brain plugin list/load</code>.
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {plugins.map((plugin) => (
              <div key={plugin.name} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {plugin.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{plugin.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onTogglePlugin(plugin.name)}
                  aria-label={`${plugin.loaded ? 'Unload' : 'Load'} plugin ${plugin.name}`}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    plugin.loaded
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950'
                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {plugin.loaded ? 'Loaded' : 'Load'}
                </button>
              </div>
            ))}
          </div>

          <form
            onSubmit={handlePluginSubmit}
            className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3"
            noValidate
          >
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Register Custom Plugin
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="plugin-name-input"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Plugin slug <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  id="plugin-name-input"
                  type="text"
                  value={pluginName}
                  onChange={(e) => {
                    setPluginName(e.target.value);
                    if (pluginError) setPluginError(null);
                  }}
                  placeholder="kube-context-prompt"
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div>
                <label
                  htmlFor="plugin-desc-input"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Description
                </label>
                <input
                  id="plugin-desc-input"
                  type="text"
                  value={pluginDesc}
                  onChange={(e) => setPluginDesc(e.target.value)}
                  placeholder="Injects kubectl namespace context"
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </div>
            {pluginError && (
              <p
                role="alert"
                className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2"
              >
                {pluginError}
              </p>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add &amp; Load Plugin
            </button>
          </form>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Install brain.zsh Locally
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Native Zsh scripts in this repository (<code className="text-slate-700 dark:text-slate-300">brain.zsh</code>,{' '}
              <code className="text-slate-700 dark:text-slate-300">install.sh</code>,{' '}
              <code className="text-slate-700 dark:text-slate-300">Formula/brain.zsh.rb</code>) now mirror custom hooks and playbook export/import.
            </p>
          </div>

          <div className="space-y-3">
            {INSTALL_SNIPPETS.map((snippet) => (
              <div key={snippet.id} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {snippet.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(snippet.id, snippet.code)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    {copiedId === snippet.id ? (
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
                <pre className="rounded-lg bg-slate-950 border border-slate-800 text-slate-200 p-3 text-[11px] font-mono overflow-x-auto">
                  {snippet.code}
                </pre>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
