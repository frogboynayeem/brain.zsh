import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Upload, X } from 'lucide-react';
import {
  buildPlaybookFromStore,
  parsePlaybookText,
  PlaybookFormat,
  previewPlaybookImport,
  serializePlaybook,
  ShoelacePlaybook,
} from '../engine/playbooks';
import { ShoelaceStore } from '../engine/shoelace';

interface PlaybookModalProps {
  initialTab: 'export' | 'import';
  store: ShoelaceStore;
  onImportPlaybook: (playbook: ShoelacePlaybook, mode: 'merge' | 'replace') => void;
  onClose: () => void;
}

const SAMPLE_TEAM_YAML = `version: "1.0"
name: "platform-team-pack"
exportedAt: "2026-11-28T10:00:00Z"
entries:
  - commandType: "docker"
    command: "docker compose up"
    exitCode: 1
    errorSample: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock"
    fixText: "sudo systemctl start docker"
    successCount: 7
    failureCount: 0
  - commandType: "rust"
    command: "cargo test"
    exitCode: 101
    errorSample: "error[E0433]: failed to resolve: use of undeclared crate or module 'serde_json'"
    fixText: "cargo add serde_json"
    successCount: 4
    failureCount: 0`;

export const PlaybookModal: React.FC<PlaybookModalProps> = ({
  initialTab,
  store,
  onImportPlaybook,
  onClose,
}) => {
  const [tab, setTab] = useState<'export' | 'import'>(initialTab);
  const [exportName, setExportName] = useState('shoelace-team-playbook');
  const [exportFormat, setExportFormat] = useState<PlaybookFormat>('yaml');
  const [copied, setCopied] = useState(false);

  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importError, setImportError] = useState<string | null>(null);

  const exportedPlaybook = useMemo(
    () => buildPlaybookFromStore(store, exportName.trim() || 'shoelace-playbook'),
    [store, exportName]
  );

  const exportedText = useMemo(
    () => serializePlaybook(exportedPlaybook, exportFormat),
    [exportedPlaybook, exportFormat]
  );

  const parsedImport = useMemo(() => {
    if (!importText.trim()) return null;
    return parsePlaybookText(importText);
  }, [importText]);

  const importPreview = useMemo(() => {
    if (!parsedImport?.playbook) return null;
    return previewPlaybookImport(store, parsedImport.playbook);
  }, [parsedImport, store]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const ext = exportFormat === 'json' ? 'json' : 'yaml';
    const mime = exportFormat === 'json' ? 'application/json' : 'text/yaml';
    const blob = new Blob([exportedText], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exportName.trim() || 'shoelace-playbook'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommitImport = (e: React.FormEvent) => {
    e.preventDefault();
    const res = parsePlaybookText(importText);
    if (res.error || !res.playbook) {
      setImportError(res.error ?? 'Unable to parse playbook.');
      return;
    }
    setImportError(null);
    onImportPlaybook(res.playbook, importMode);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playbook-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="playbook-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Portable Shoelace Playbooks
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Share sanitized error signatures and verified fixes across machines or Git repositories in JSON or YAML.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playbook modal"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'export'}
            onClick={() => setTab('export')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'export'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Export Playbook
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'import'}
            onClick={() => setTab('import')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'import'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Import Playbook
          </button>
        </div>

        {tab === 'export' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1">
                <label htmlFor="playbook-export-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Playbook name
                </label>
                <input
                  id="playbook-export-name"
                  type="text"
                  value={exportName}
                  onChange={(e) => setExportName(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setExportFormat('yaml')}
                  className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors ${
                    exportFormat === 'yaml'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  YAML
                </button>
                <button
                  type="button"
                  onClick={() => setExportFormat('json')}
                  className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors ${
                    exportFormat === 'json'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  JSON
                </button>
              </div>
            </div>

            <pre
              data-testid="playbook-export-preview"
              className="rounded-lg bg-slate-950 text-slate-200 p-4 text-xs font-mono max-h-64 overflow-auto leading-relaxed"
            >
              {exportedText}
            </pre>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {exportedPlaybook.entries.length} sanitized entries ready
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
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
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download .{exportFormat}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCommitImport} className="space-y-4" noValidate>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="playbook-import-textarea" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Paste JSON or YAML playbook
              </label>
              <button
                type="button"
                onClick={() => {
                  setImportText(SAMPLE_TEAM_YAML);
                  setImportError(null);
                }}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
              >
                Load sample team pack
              </button>
            </div>

            <textarea
              id="playbook-import-textarea"
              rows={8}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                if (importError) setImportError(null);
              }}
              placeholder="Paste exported Shoelace YAML or JSON here..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
            />

            {importPreview && (
              <div
                data-testid="playbook-import-preview"
                className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-medium">
                  Parsed &quot;{importPreview.playbookName}&quot; ({importPreview.totalEntries} entries)
                </span>
                <span className="font-mono tabular-nums">
                  {importPreview.newEntries.length} new · {importPreview.mergedEntries.length} matching existing
                </span>
              </div>
            )}

            {(importError || parsedImport?.error) && (
              <p
                role="alert"
                className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2"
              >
                {importError || parsedImport?.error}
              </p>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setImportMode('merge')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    importMode === 'merge'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Merge by signature
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    importMode === 'replace'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Replace store
                </button>
              </div>

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Import Playbook
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
