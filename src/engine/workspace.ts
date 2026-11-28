// Port of brain session (Zellij/tmux + layouts/*.kdl), brain doctor, and brain plugin

export type LayoutKey = 'dev' | 'ops' | 'research';

export interface LayoutPaneSpec {
  id: string;
  title: string;
  command: string;
  fallback: string;
  sizeLabel: string;
}

export interface ZellijLayoutSpec {
  key: LayoutKey;
  name: string;
  file: string;
  description: string;
  panes: LayoutPaneSpec[];
  kdlSource: string;
}

export interface TerminalSession {
  id: string;
  name: string;
  backend: 'zellij' | 'tmux';
  layout: LayoutKey;
  cwd: string;
  attached: boolean;
  createdAt: string;
}

export interface ToolCheckItem {
  name: string;
  category: 'navigation' | 'git' | 'files' | 'session' | 'memory' | 'system';
  available: boolean;
  fallback: string;
  purpose: string;
}

export interface BrainPluginItem {
  name: string;
  path: string;
  loaded: boolean;
  description: string;
}

export const ZELLIJ_LAYOUTS: Record<LayoutKey, ZellijLayoutSpec> = {
  dev: {
    key: 'dev',
    name: 'Development (3-Pane)',
    file: 'layouts/dev.kdl',
    description: 'Editor (60% left) paired with interactive Zsh terminal (top-right) and lazygit/yazi browser (bottom-right).',
    panes: [
      {
        id: 'editor',
        title: 'Editor',
        command: 'nvim .',
        fallback: 'zsh',
        sizeLabel: '60% width',
      },
      {
        id: 'terminal',
        title: 'Shell',
        command: 'zsh',
        fallback: 'sh',
        sizeLabel: '40% x 50%',
      },
      {
        id: 'git-files',
        title: 'Git / Files',
        command: 'lazygit',
        fallback: 'yazi -> zsh',
        sizeLabel: '40% x 50%',
      },
    ],
    kdlSource: `layout {
  default_cwd "."
  clear_defaults true

  pane split_direction="vertical" {
    pane size="60%" { plugin location="zellij:tab-bar" }
    pane { command "bash"; args "-c" "if command -v nvim &>/dev/null; then exec nvim .; else exec zsh; fi" }
  }
  pane split_direction="vertical" {
    pane size="50%" { command "zsh" }
    pane { command "bash"; args "-c" "if command -v lazygit &>/dev/null; then exec lazygit; elif command -v yazi &>/dev/null; then exec yazi; else exec zsh; fi" }
  }
}`,
  },
  ops: {
    key: 'ops',
    name: 'Operations (4-Pane)',
    file: 'layouts/ops.kdl',
    description: 'Process monitor (btop/htop) and live system logs across the top row; interactive Zsh and ops cheat-sheet on the bottom.',
    panes: [
      {
        id: 'procs',
        title: 'Processes',
        command: 'btop',
        fallback: 'htop',
        sizeLabel: '60% top-left',
      },
      {
        id: 'logs',
        title: 'System Logs',
        command: 'tail -f /var/log/syslog',
        fallback: 'journalctl -f',
        sizeLabel: '40% top-right',
      },
      {
        id: 'shell',
        title: 'Ops Shell',
        command: 'zsh',
        fallback: 'bash',
        sizeLabel: '60% bottom-left',
      },
      {
        id: 'quick',
        title: 'Quick Actions',
        command: 'duf / ss -tln / df -h',
        fallback: 'zsh',
        sizeLabel: '40% bottom-right',
      },
    ],
    kdlSource: `layout {
  default_cwd "."
  clear_defaults true

  pane split_direction="horizontal" {
    pane split_direction="vertical" {
      pane size="60%" { command "btop || htop" }
      pane { command "tail -f /var/log/syslog || journalctl -f" }
    }
    pane split_direction="vertical" {
      pane size="60%" { command "zsh" }
      pane { command "echo 'Ops Commands: duf, btop, journalctl, ss -tln, df -h'; exec zsh" }
    }
  }
}`,
  },
  research: {
    key: 'research',
    name: 'Research (3-Pane)',
    file: 'layouts/research.kdl',
    description: 'Markdown scratchpad in nvim (40% left) beside a Zsh shell and docs helper pane (cheat, tldr, man, navi).',
    panes: [
      {
        id: 'notes',
        title: 'Research Notes',
        command: 'nvim +markdown',
        fallback: 'zsh',
        sizeLabel: '40% left',
      },
      {
        id: 'shell',
        title: 'Shell',
        command: 'zsh',
        fallback: 'sh',
        sizeLabel: '60% top-right',
      },
      {
        id: 'helpers',
        title: 'Docs Helpers',
        command: 'cheat / tldr / man / navi',
        fallback: 'zsh',
        sizeLabel: '60% bottom-right',
      },
    ],
    kdlSource: `layout {
  default_cwd "."
  clear_defaults true

  pane split_direction="vertical" {
    pane size="40%" { command "nvim +'set syntax=markdown' +'normal i# Research Notes'" }
    pane split_direction="vertical" {
      pane size="60%" { command "zsh" }
      pane { command "echo 'Research helpers: cheat, tldr, man, navi'; exec zsh" }
    }
  }
}`,
  },
};

export function createInitialTools(): ToolCheckItem[] {
  return [
    { name: 'sqlite3', category: 'memory', available: true, fallback: 'Shoelace disabled', purpose: 'Shoelace v2 WAL persistence' },
    { name: 'jq', category: 'system', available: true, fallback: 'plain text payload', purpose: 'Formats JSON payloads for custom hooks & playbooks' },
    { name: 'atuin', category: 'navigation', available: true, fallback: 'fc -l | grep', purpose: 'Interactive command history search' },
    { name: 'zoxide', category: 'navigation', available: true, fallback: 'builtin cd', purpose: 'Frecency directory jumping' },
    { name: 'fzf', category: 'navigation', available: true, fallback: 'ls / plain menu', purpose: 'Fuzzy picker for files & sessions' },
    { name: 'lazygit', category: 'git', available: true, fallback: 'git status -sb', purpose: 'Interactive Git TUI' },
    { name: 'yazi', category: 'files', available: false, fallback: 'fd + fzf -> ls -la', purpose: 'Terminal file manager' },
    { name: 'fd', category: 'files', available: true, fallback: 'find . -maxdepth 2', purpose: 'Fast shallow file tree builder' },
    { name: 'rg', category: 'files', available: true, fallback: 'grep -rn', purpose: 'Code search engine' },
    { name: 'bat', category: 'files', available: true, fallback: 'cat', purpose: 'Syntax-highlighted file previews' },
    { name: 'eza', category: 'files', available: false, fallback: 'ls -la', purpose: 'Modern directory listings' },
    { name: 'zellij', category: 'session', available: true, fallback: 'tmux', purpose: 'KDL layout session multiplexer' },
    { name: 'nvim', category: 'system', available: true, fallback: 'vi', purpose: 'Default $EDITOR for error jumps' },
    { name: 'btop', category: 'system', available: true, fallback: 'htop', purpose: 'Operations layout process monitor' },
    { name: 'curl', category: 'system', available: true, fallback: 'local scripts only', purpose: 'Optional webhook delivery in custom hooks' },
  ];
}

export function createInitialSessions(): TerminalSession[] {
  return [
    {
      id: 'sess-1',
      name: 'gateway-dev',
      backend: 'zellij',
      layout: 'dev',
      cwd: '/home/dev/api-gateway-rs',
      attached: true,
      createdAt: '2026-11-28T09:15:00Z',
    },
    {
      id: 'sess-2',
      name: 'prod-ops',
      backend: 'zellij',
      layout: 'ops',
      cwd: '/home/dev/storefront-next',
      attached: false,
      createdAt: '2026-11-28T10:02:00Z',
    },
  ];
}

export function createInitialPlugins(): BrainPluginItem[] {
  return [
    {
      name: 'docker-prune-guard',
      path: '~/.config/brain/plugins/docker-prune-guard.zsh',
      loaded: true,
      description: 'Adds confirmation guardrails before docker system prune commands.',
    },
    {
      name: 'rust-clippy-hook',
      path: '~/.config/brain/plugins/rust-clippy-hook.zsh',
      loaded: false,
      description: 'Suggests cargo clippy flags when Rust compiler warnings exceed threshold.',
    },
    {
      name: 'git-worktree-jump',
      path: '~/.config/brain/plugins/git-worktree-jump.zsh',
      loaded: false,
      description: 'Extends brain jump with active Git worktree paths.',
    },
  ];
}

export function resolveActiveSessionBackend(tools: ToolCheckItem[]): 'zellij' | 'tmux' {
  const hasZellij = tools.find((t) => t.name === 'zellij')?.available ?? false;
  return hasZellij ? 'zellij' : 'tmux';
}
