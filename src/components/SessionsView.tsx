import React, { useState } from 'react';
import { Columns, Link2, Plus, Trash2 } from 'lucide-react';
import { LayoutKey, TerminalSession, ZELLIJ_LAYOUTS } from '../engine/workspace';

interface SessionsViewProps {
  sessions: TerminalSession[];
  backend: 'zellij' | 'tmux';
  activeCwd: string;
  defaultLayout: LayoutKey;
  onCreateSession: (name: string, layout: LayoutKey) => void;
  onAttachSession: (id: string) => void;
  onKillSession: (id: string) => void;
}

export const SessionsView: React.FC<SessionsViewProps> = ({
  sessions,
  backend,
  activeCwd,
  defaultLayout,
  onCreateSession,
  onAttachSession,
  onKillSession,
}) => {
  const [newName, setNewName] = useState('');
  const [newLayout, setNewLayout] = useState<LayoutKey>(defaultLayout);
  const [selectedLayout, setSelectedLayout] = useState<LayoutKey>(defaultLayout);
  const [validationError, setValidationError] = useState<string | null>(null);

  const layoutSpec = ZELLIJ_LAYOUTS[selectedLayout];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newName.trim().replace(/\s+/g, '-');
    if (!cleaned) {
      setValidationError('Enter a session name (e.g. api-debug or ops-monitor).');
      return;
    }
    if (sessions.some((s) => s.name.toLowerCase() === cleaned.toLowerCase())) {
      setValidationError(`Session "${cleaned}" already exists.`);
      return;
    }
    setValidationError(null);
    onCreateSession(cleaned, newLayout);
    setSelectedLayout(newLayout);
    setNewName('');
  };

  return (
    <div className="space-y-6">
      {/* Top split: Session Manager + New Session Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Terminal Sessions
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Active multiplexer:{' '}
                <span className="font-mono text-slate-800 dark:text-slate-200">{backend}</span> · default layout:{' '}
                <span className="font-mono text-slate-800 dark:text-slate-200">{defaultLayout}.kdl</span>
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {sessions.length} active
            </span>
          </div>

          {sessions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No active sessions. Create a session using the form on the right.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {sessions.map((sess) => (
                <div
                  key={sess.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {sess.name}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        {sess.layout}.kdl
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                      <span
                        className={`text-xs font-medium ${
                          sess.attached
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {sess.attached ? 'Attached' : 'Detached'}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {sess.cwd}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onAttachSession(sess.id);
                        setSelectedLayout(sess.layout);
                      }}
                      disabled={sess.attached}
                      aria-label={`Attach to session ${sess.name}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                        sess.attached
                          ? 'text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 cursor-default'
                          : 'text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {sess.attached ? 'Current' : 'Attach'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onKillSession(sess.id)}
                      aria-label={`Kill session ${sess.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Kill
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Create new session */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Create Session
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Spawns a session in <code className="text-slate-700 dark:text-slate-300">{activeCwd}</code> with one of the built-in KDL layouts.
            </p>
          </div>

          <form onSubmit={handleCreate} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="session-name-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Session name <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                id="session-name-input"
                type="text"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="e.g. backend-debug"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Layout template
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['dev', 'ops', 'research'] as LayoutKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setNewLayout(key);
                      setSelectedLayout(key);
                    }}
                    className={`px-3 py-2 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap ${
                      newLayout === key
                        ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {key}.kdl
                  </button>
                ))}
              </div>
            </div>

            {validationError && (
              <p
                role="alert"
                className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2"
              >
                {validationError}
              </p>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Launch Session
            </button>
          </form>
        </section>
      </div>

      {/* Layout Blueprint Inspector */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Columns className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              Zellij KDL Layout Inspector
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{layoutSpec.description}</p>
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
            role="tablist"
            aria-label="Zellij layouts"
          >
            {(['dev', 'ops', 'research'] as LayoutKey[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selectedLayout === key}
                onClick={() => setSelectedLayout(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedLayout === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {ZELLIJ_LAYOUTS[key].file}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Visual Pane Geometry */}
          <div className="lg:col-span-7 bg-slate-900 dark:bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col gap-2 min-h-[260px]">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-2 pb-1 border-b border-slate-800">
              <span>zellij:tab-bar · {layoutSpec.name}</span>
              <span>Alt-h/j/k/l navigate panes</span>
            </div>

            {selectedLayout === 'dev' && (
              <div className="flex-1 grid grid-cols-12 gap-2">
                <div className="col-span-7 rounded-lg border border-slate-700 bg-slate-800/70 p-3 flex flex-col justify-between">
                  <span className="text-xs font-mono font-semibold text-sky-300">
                    {layoutSpec.panes[0].title} ({layoutSpec.panes[0].sizeLabel})
                  </span>
                  <div className="space-y-1 text-xs font-mono">
                    <p className="text-slate-200">$ {layoutSpec.panes[0].command}</p>
                    <p className="text-slate-400">Fallback: {layoutSpec.panes[0].fallback}</p>
                  </div>
                </div>
                <div className="col-span-5 grid grid-rows-2 gap-2">
                  {layoutSpec.panes.slice(1).map((pane) => (
                    <div
                      key={pane.id}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 p-3 flex flex-col justify-between"
                    >
                      <span className="text-xs font-mono font-semibold text-emerald-300">
                        {pane.title}
                      </span>
                      <div className="space-y-0.5 text-[11px] font-mono">
                        <p className="text-slate-200">$ {pane.command}</p>
                        <p className="text-slate-400">Fallback: {pane.fallback}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedLayout === 'ops' && (
              <div className="flex-1 grid grid-cols-12 grid-rows-2 gap-2">
                {layoutSpec.panes.map((pane, idx) => (
                  <div
                    key={pane.id}
                    className={`${
                      idx % 2 === 0 ? 'col-span-7' : 'col-span-5'
                    } rounded-lg border border-slate-700 bg-slate-800/70 p-3 flex flex-col justify-between`}
                  >
                    <span className="text-xs font-mono font-semibold text-amber-300">
                      {pane.title} ({pane.sizeLabel})
                    </span>
                    <div className="space-y-0.5 text-[11px] font-mono">
                      <p className="text-slate-200">$ {pane.command}</p>
                      <p className="text-slate-400">Fallback: {pane.fallback}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedLayout === 'research' && (
              <div className="flex-1 grid grid-cols-12 gap-2">
                <div className="col-span-5 rounded-lg border border-slate-700 bg-slate-800/70 p-3 flex flex-col justify-between">
                  <span className="text-xs font-mono font-semibold text-cyan-300">
                    {layoutSpec.panes[0].title} ({layoutSpec.panes[0].sizeLabel})
                  </span>
                  <div className="space-y-1 text-xs font-mono">
                    <p className="text-slate-200">$ {layoutSpec.panes[0].command}</p>
                    <p className="text-slate-400">Fallback: {layoutSpec.panes[0].fallback}</p>
                  </div>
                </div>
                <div className="col-span-7 grid grid-rows-2 gap-2">
                  {layoutSpec.panes.slice(1).map((pane) => (
                    <div
                      key={pane.id}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 p-3 flex flex-col justify-between"
                    >
                      <span className="text-xs font-mono font-semibold text-emerald-300">
                        {pane.title}
                      </span>
                      <div className="space-y-0.5 text-[11px] font-mono">
                        <p className="text-slate-200">$ {pane.command}</p>
                        <p className="text-slate-400">Fallback: {pane.fallback}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* KDL Source */}
          <div className="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-xl p-4 overflow-x-auto">
            <pre className="text-xs font-mono text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
              {layoutSpec.kdlSource}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
};
