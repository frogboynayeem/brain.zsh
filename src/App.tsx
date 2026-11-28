import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Brain,
  Columns,
  FlaskConical,
  FolderGit2,
  Menu,
  Moon,
  ShieldCheck,
  Stethoscope,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { ConsoleView } from './components/ConsoleView';
import { DoctorPluginsView } from './components/DoctorPluginsView';
import { LabsAuditorView } from './components/LabsAuditorView';
import { ProjectContextView } from './components/ProjectContextView';
import { SessionsView } from './components/SessionsView';
import { ShoelaceView } from './components/ShoelaceView';
import { createDefaultHookConfig, CustomHookConfig } from './engine/customHooks';
import { executeBrainCommand, TerminalLine } from './engine/dispatcher';
import { applyPlaybookImport, ShoelacePlaybook } from './engine/playbooks';
import {
  detectProject,
  getPresetFingerprint,
  ProjectCacheEntry,
  WORKSPACE_PRESETS,
} from './engine/projectDetect';
import {
  clearStore,
  createSeedShoelaceStore,
  forgetError,
  learnFix,
  recordFixApplication,
  ShoelaceStore,
} from './engine/shoelace';
import {
  BrainPluginItem,
  createInitialPlugins,
  createInitialSessions,
  createInitialTools,
  LayoutKey,
  resolveActiveSessionBackend,
  TerminalSession,
  ToolCheckItem,
} from './engine/workspace';

type NavTab = 'console' | 'shoelace' | 'labs' | 'analytics' | 'project' | 'sessions' | 'doctor';
type ThemeMode = 'light' | 'dark';

const STORAGE_KEY_SHOELACE = 'brain_zsh_shoelace_v2';
const STORAGE_KEY_CACHE = 'brain_zsh_project_cache_v1';
const STORAGE_KEY_SESSIONS = 'brain_zsh_sessions_v1';
const STORAGE_KEY_THEME = 'brain_zsh_theme_v1';
const STORAGE_KEY_HOOK = 'brain_zsh_custom_hook_v1';
const STORAGE_KEY_PREFS = 'brain_zsh_prefs_v1';

function loadFromStorage<T>(key: string, fallback: () => T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'console', label: 'Command Console', icon: Terminal },
  { id: 'shoelace', label: 'Shoelace & Playbooks', icon: ShieldCheck },
  { id: 'labs', label: 'Labs & Auditor', icon: FlaskConical },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'project', label: 'Project & Hooks', icon: FolderGit2 },
  { id: 'sessions', label: 'Sessions & Layouts', icon: Columns },
  { id: 'doctor', label: 'Doctor & Dotfiles', icon: Stethoscope },
];

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('console');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [theme, setTheme] = useState<ThemeMode>(() =>
    loadFromStorage<ThemeMode>(STORAGE_KEY_THEME, () => 'light')
  );

  const [presetId, setPresetId] = useState<string>(WORKSPACE_PRESETS[0].id);
  const [shoelace, setShoelace] = useState<ShoelaceStore>(() =>
    loadFromStorage(STORAGE_KEY_SHOELACE, createSeedShoelaceStore)
  );
  const [projectCache, setProjectCache] = useState<ProjectCacheEntry[]>(() =>
    loadFromStorage(STORAGE_KEY_CACHE, () => [
      {
        cwd: WORKSPACE_PRESETS[0].cwd,
        type: 'rust',
        subtype: 'binary',
        run: 'cargo run',
        test: 'cargo test',
        build: 'cargo build',
        cachedAt: '2026-11-28T09:00:00Z',
      },
      {
        cwd: WORKSPACE_PRESETS[1].cwd,
        type: 'node',
        subtype: 'next',
        run: 'npm run dev',
        test: 'npm test',
        build: 'npm run build',
        cachedAt: '2026-11-28T09:42:00Z',
      },
    ])
  );
  const [sessions, setSessions] = useState<TerminalSession[]>(() =>
    loadFromStorage(STORAGE_KEY_SESSIONS, createInitialSessions)
  );
  const [hookConfig, setHookConfig] = useState<CustomHookConfig>(() =>
    loadFromStorage(STORAGE_KEY_HOOK, createDefaultHookConfig)
  );
  const [prefs, setPrefs] = useState<{ autonomousThreshold: number; defaultLayout: LayoutKey }>(() =>
    loadFromStorage(STORAGE_KEY_PREFS, () => ({ autonomousThreshold: 3, defaultLayout: 'dev' }))
  );
  const [tools, setTools] = useState<ToolCheckItem[]>(createInitialTools);
  const [plugins, setPlugins] = useState<BrainPluginItem[]>(createInitialPlugins);

  const activePreset = useMemo(
    () => WORKSPACE_PRESETS.find((p) => p.id === presetId) ?? WORKSPACE_PRESETS[0],
    [presetId]
  );

  const detectedProject = useMemo(
    () =>
      detectProject(
        activePreset.files,
        activePreset.manifestContent,
        activePreset.gitRepo
      ),
    [activePreset]
  );

  const [lastCommand, setLastCommand] = useState(activePreset.sampleCommand);
  const [lastExit, setLastExit] = useState(activePreset.sampleExitCode);
  const [lastStderr, setLastStderr] = useState(activePreset.sampleStderr);
  const [consecutiveFailures, setConsecutiveFailures] = useState(1);
  const [commandHistory, setCommandHistory] = useState<string[]>(['brain', 'brain fix', 'brain hook']);
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([
    {
      id: 'boot-1',
      tone: 'accent',
      text: 'BRAIN — Deterministic Debugging Memory & Project OS (Web Workbench)',
    },
    {
      id: 'boot-2',
      tone: 'muted',
      text: 'Shoelace v2 offline recall online · Custom external hooks ready · Type "brain help" or pick a quick command.',
    },
  ]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(STORAGE_KEY_THEME, JSON.stringify(theme));
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_SHOELACE, JSON.stringify(shoelace));
    } catch {
      // ignore storage quota errors
    }
  }, [shoelace]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_CACHE, JSON.stringify(projectCache));
    } catch {
      // ignore storage quota errors
    }
  }, [projectCache]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_SESSIONS, JSON.stringify(sessions));
    } catch {
      // ignore storage quota errors
    }
  }, [sessions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_HOOK, JSON.stringify(hookConfig));
    } catch {
      // ignore storage quota errors
    }
  }, [hookConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
    } catch {
      // ignore storage quota errors
    }
  }, [prefs]);

  const sessionBackend = useMemo(() => resolveActiveSessionBackend(tools), [tools]);

  const handleSelectPreset = (nextId: string) => {
    const next = WORKSPACE_PRESETS.find((p) => p.id === nextId);
    if (!next) return;
    setPresetId(next.id);
    setLastCommand(next.sampleCommand);
    setLastExit(next.sampleExitCode);
    setLastStderr(next.sampleStderr);
    setConsecutiveFailures(0);
    setTerminalLines((prev) => [
      ...prev,
      {
        id: `cd-${Date.now()}`,
        tone: 'muted',
        text: `Switched workspace to ${next.cwd}`,
      },
    ]);
  };

  const handleRunCommand = (rawCmd: string) => {
    if (rawCmd.trim() === 'clear') {
      setTerminalLines([]);
      return;
    }

    const res = executeBrainCommand(rawCmd, {
      activePreset,
      shoelace,
      tools,
      sessions,
      plugins,
      projectCache,
      hookConfig,
      autonomousThreshold: prefs.autonomousThreshold,
      lastCommand,
      lastExit,
      lastStderr,
      consecutiveFailures,
    });

    setCommandHistory((prev) => [...prev.slice(-29), rawCmd]);
    setTerminalLines((prev) => [...prev.slice(-120), ...res.lines]);

    if (res.patch.shoelace) setShoelace(res.patch.shoelace);
    if (res.patch.sessions) setSessions(res.patch.sessions);
    if (res.patch.plugins) setPlugins(res.patch.plugins);
    if (res.patch.projectCache) setProjectCache(res.patch.projectCache);
    if (res.patch.lastCommand !== undefined) setLastCommand(res.patch.lastCommand);
    if (res.patch.lastExit !== undefined) setLastExit(res.patch.lastExit);
    if (res.patch.lastStderr !== undefined) setLastStderr(res.patch.lastStderr);
    if (res.patch.consecutiveFailures !== undefined) {
      setConsecutiveFailures(res.patch.consecutiveFailures);
    }
  };

  const handleLearnFix = (input: {
    errorText: string;
    fixText: string;
    command: string;
    exitCode: number;
  }) => {
    const learned = learnFix(shoelace, {
      errorText: input.errorText,
      fixText: input.fixText,
      command: input.command,
      exitCode: input.exitCode,
      cwd: activePreset.cwd,
      projectFingerprint: getPresetFingerprint(activePreset),
      projectFiles: activePreset.files,
    });
    setShoelace(learned.store);
  };

  const handleApplyFix = (fixId: number, succeeded: boolean) => {
    setShoelace((prev) => recordFixApplication(prev, fixId, succeeded));
    if (succeeded) {
      setConsecutiveFailures(0);
    }
  };

  const handleImportPlaybook = (playbook: ShoelacePlaybook, mode: 'merge' | 'replace') => {
    setShoelace((prev) => applyPlaybookImport(prev, playbook, mode));
  };

  const handleCreateSession = (name: string, layout: LayoutKey) => {
    const created: TerminalSession = {
      id: `sess-${Date.now()}`,
      name,
      backend: sessionBackend,
      layout,
      cwd: activePreset.cwd,
      attached: true,
      createdAt: new Date().toISOString(),
    };
    setSessions((prev) => [created, ...prev.map((s) => ({ ...s, attached: false }))]);
  };

  const handleAttachSession = (id: string) => {
    setSessions((prev) => prev.map((s) => ({ ...s, attached: s.id === id })));
  };

  const handleKillSession = (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleToggleTool = (toolName: string) => {
    setTools((prev) =>
      prev.map((t) => (t.name === toolName ? { ...t, available: !t.available } : t))
    );
  };

  const handleTogglePlugin = (pluginName: string) => {
    setPlugins((prev) =>
      prev.map((p) => (p.name === pluginName ? { ...p, loaded: !p.loaded } : p))
    );
  };

  const handleAddPlugin = (name: string, description: string) => {
    setPlugins((prev) => [
      {
        name,
        path: `~/.config/brain/plugins/${name}.zsh`,
        loaded: true,
        description,
      },
      ...prev,
    ]);
  };

  const handleCacheDetected = (entry: ProjectCacheEntry) => {
    setProjectCache((prev) => [entry, ...prev.filter((item) => item.cwd !== entry.cwd)]);
  };

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Command Console';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800">
          <Brain className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
          <span className="font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            brain.zsh
          </span>
        </div>

        <nav aria-label="Workspace modules" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p className="font-mono text-slate-700 dark:text-slate-300 truncate">{activePreset.name}</p>
          <p className="tabular-nums">
            {shoelace.errors.length} indexed errors · {sessions.length} sessions
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-50 w-64 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Brain className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span className="font-semibold text-base text-slate-900 dark:text-slate-100">
                  brain.zsh
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Strict single-row Top Bar: Breadcrumb left, Light/Dark toggle + 1 primary CTA right */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                brain.zsh
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              data-testid="theme-toggle"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {theme === 'light' ? (
                <>
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Light</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('console');
                handleRunCommand('brain doctor');
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Run brain doctor
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'console' && (
            <ConsoleView
              activePreset={activePreset}
              detectedProject={detectedProject}
              hookConfig={hookConfig}
              autonomousThreshold={prefs.autonomousThreshold}
              consecutiveFailures={consecutiveFailures}
              terminalLines={terminalLines}
              commandHistory={commandHistory}
              onSelectPreset={handleSelectPreset}
              onRunCommand={handleRunCommand}
              onClearTerminal={() => setTerminalLines([])}
            />
          )}

          {activeTab === 'shoelace' && (
            <ShoelaceView
              store={shoelace}
              activePreset={activePreset}
              lastStderr={lastStderr}
              lastCommand={lastCommand}
              lastExit={lastExit}
              onLearnFix={handleLearnFix}
              onApplyFix={handleApplyFix}
              onForgetError={(id) => setShoelace((prev) => forgetError(prev, id))}
              onImportPlaybook={handleImportPlaybook}
              onClearAll={() => setShoelace(clearStore())}
              onResetSeed={() => setShoelace(createSeedShoelaceStore())}
            />
          )}

          {activeTab === 'labs' && <LabsAuditorView />}

          {activeTab === 'analytics' && <AnalyticsView store={shoelace} />}

          {activeTab === 'project' && (
            <ProjectContextView
              activePreset={activePreset}
              hookConfig={hookConfig}
              projectCache={projectCache}
              lastCommand={lastCommand}
              lastExit={lastExit}
              lastStderr={lastStderr}
              onChangeHookConfig={setHookConfig}
              onCacheDetected={handleCacheDetected}
              onClearCache={() => setProjectCache([])}
            />
          )}

          {activeTab === 'sessions' && (
            <SessionsView
              sessions={sessions}
              backend={sessionBackend}
              activeCwd={activePreset.cwd}
              defaultLayout={prefs.defaultLayout}
              onCreateSession={handleCreateSession}
              onAttachSession={handleAttachSession}
              onKillSession={handleKillSession}
            />
          )}

          {activeTab === 'doctor' && (
            <DoctorPluginsView
              tools={tools}
              plugins={plugins}
              hookConfig={hookConfig}
              autonomousThreshold={prefs.autonomousThreshold}
              defaultLayout={prefs.defaultLayout}
              onChangeAutonomousThreshold={(val) =>
                setPrefs((prev) => ({ ...prev, autonomousThreshold: val }))
              }
              onChangeDefaultLayout={(layout) =>
                setPrefs((prev) => ({ ...prev, defaultLayout: layout }))
              }
              onToggleTool={handleToggleTool}
              onTogglePlugin={handleTogglePlugin}
              onAddPlugin={handleAddPlugin}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
