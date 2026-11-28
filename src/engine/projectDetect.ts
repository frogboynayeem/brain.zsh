// Port of core/detect.sh, brain.zsh _brain_project_detect, and ai/router.zsh context builder

import { computeProjectFingerprint } from './shoelace';

export type ProjectKind = 'rust' | 'node' | 'python' | 'go' | 'docker' | 'git' | 'global';

export interface DetectedProject {
  type: ProjectKind;
  subtype: string;
  label: string;
  run: string;
  test: string;
  build: string;
}

export interface WorkspacePreset {
  id: string;
  name: string;
  cwd: string;
  files: string[];
  manifestContent: string;
  gitRepo: boolean;
  gitBranch: string;
  gitDirty: number;
  recentCommits: string[];
  fingerprintKey: string;
  sampleStderr: string;
  sampleCommand: string;
  sampleExitCode: number;
}

export interface ProjectCacheEntry {
  cwd: string;
  type: ProjectKind;
  subtype: string;
  run: string;
  test: string;
  build: string;
  cachedAt: string;
}

export function detectProject(
  files: string[],
  manifestContent = '',
  hasGit = true
): DetectedProject {
  const fileSet = new Set(files.map((f) => f.trim()));
  const manifestLower = manifestContent.toLowerCase();

  // Rust
  if (fileSet.has('Cargo.toml')) {
    const isWorkspace = /\[workspace\]/.test(manifestContent);
    const subtype = isWorkspace ? 'workspace' : 'binary';
    return {
      type: 'rust',
      subtype,
      label: `rust:${subtype}`,
      run: 'cargo run',
      test: 'cargo test',
      build: 'cargo build',
    };
  }

  // Node.js
  if (fileSet.has('package.json')) {
    let subtype = 'generic';
    if (manifestLower.includes('next')) subtype = 'next';
    else if (manifestLower.includes('vite')) subtype = 'vite';
    else if (manifestLower.includes('@nestjs')) subtype = 'nest';
    return {
      type: 'node',
      subtype,
      label: `node:${subtype}`,
      run: 'npm run dev',
      test: 'npm test',
      build: 'npm run build',
    };
  }

  // Python
  if (fileSet.has('pyproject.toml')) {
    let subtype = 'pyproject';
    if (manifestLower.includes('fastapi')) subtype = 'fastapi';
    else if (manifestLower.includes('django')) subtype = 'django';
    const modMatch = manifestContent.match(/module\s*=\s*"([^"]+)"/);
    const modName = modMatch ? modMatch[1] : 'main';
    return {
      type: 'python',
      subtype,
      label: `python:${subtype}`,
      run: `python3 -m ${modName}`,
      test: 'pytest',
      build: '',
    };
  }
  if (fileSet.has('requirements.txt')) {
    return {
      type: 'python',
      subtype: 'requirements',
      label: 'python:requirements',
      run: 'python3 main.py',
      test: 'pytest',
      build: '',
    };
  }

  // Go
  if (fileSet.has('go.mod')) {
    return {
      type: 'go',
      subtype: 'module',
      label: 'go:module',
      run: 'go run .',
      test: 'go test ./...',
      build: 'go build',
    };
  }

  // Docker
  if (
    fileSet.has('docker-compose.yml') ||
    fileSet.has('docker-compose.yaml') ||
    fileSet.has('Dockerfile')
  ) {
    return {
      type: 'docker',
      subtype: 'compose',
      label: 'docker:compose',
      run: 'docker compose up',
      test: '',
      build: 'docker compose build',
    };
  }

  // Generic Git
  if (hasGit || fileSet.has('.git')) {
    return {
      type: 'git',
      subtype: 'generic',
      label: 'git:generic',
      run: '',
      test: '',
      build: '',
    };
  }

  return {
    type: 'global',
    subtype: 'none',
    label: 'global',
    run: '',
    test: '',
    build: '',
  };
}

export function validateAiModelFlag(
  model: string,
  aiBin: 'opencode' | 'claude' | 'llm' | 'none'
): { flag: string; warning: string | null } {
  const trimmed = model.trim();
  if (!trimmed || aiBin === 'none') {
    return { flag: '', warning: null };
  }

  const warning =
    !trimmed.includes('/') && aiBin === 'opencode'
      ? `BRAIN_AI_MODEL='${trimmed}' may be invalid — opencode requires provider/model format (e.g. openrouter/hermes-3-llama-3.1-70b).`
      : null;

  const flag = aiBin === 'llm' ? `-m ${trimmed}` : `--model ${trimmed}`;
  return { flag, warning };
}

export function buildAiContextPrompt(params: {
  project: DetectedProject;
  gitRepo: boolean;
  gitBranch: string;
  gitDirty: number;
  recentCommits: string[];
  lastCommand: string;
  lastExit: number;
  files: string[];
  query?: string;
  attachedFile?: string;
}): string {
  const parts: string[] = [];

  if (params.project.type !== 'global') {
    parts.push(`[project: ${params.project.label}]`);
  }

  if (params.gitRepo && params.gitBranch) {
    const dirtySuffix = params.gitDirty > 0 ? ` | dirty: ${params.gitDirty} files` : '';
    parts.push(`[branch: ${params.gitBranch}${dirtySuffix}]`);
    if (params.recentCommits.length > 0) {
      parts.push(`[commits: ${params.recentCommits.slice(0, 3).join('; ')}]`);
    }
  }

  parts.push(`[last command: ${params.lastCommand || 'none'} | exit: ${params.lastExit}]`);
  parts.push(`[files: ${params.files.slice(0, 20).join(' ')}]`);

  let prompt = parts.join(' ');
  if (params.attachedFile) {
    prompt += `\n\n-- File: ${params.attachedFile} --\n(first 200 lines injected)\n-- end --`;
  }
  if (params.query?.trim()) {
    prompt += `\n\n${params.query.trim()}`;
  }

  return prompt;
}

export const WORKSPACE_PRESETS: WorkspacePreset[] = [
  {
    id: 'api-gateway-rs',
    name: 'api-gateway-rs',
    cwd: '/home/dev/api-gateway-rs',
    files: ['Cargo.toml', 'Cargo.lock', 'src/main.rs', 'src/router.rs', 'src/auth.rs', 'README.md'],
    manifestContent: `[package]\nname = "api-gateway-rs"\nversion = "0.4.2"\nedition = "2021"\n\n[dependencies]\ntokio = "1.40"\naxum = "0.7"`,
    gitRepo: true,
    gitBranch: 'feat/rate-limiter',
    gitDirty: 3,
    recentCommits: [
      'a81c2f4 Add token bucket middleware',
      '71d4e90 Switch router config parser to serde',
      '3b9a021 Initial Axum gateway scaffold',
    ],
    fingerprintKey: 'rust:api-gateway-rs',
    sampleStderr: `error[E0308]: mismatched types\n  --> src/router.rs:42:18\n   |\n42 |     let port: u16 = env_port;\n   |               ---   ^^^^^^^^ expected u16, found String`,
    sampleCommand: 'cargo build',
    sampleExitCode: 101,
  },
  {
    id: 'storefront-next',
    name: 'storefront-next',
    cwd: '/home/dev/storefront-next',
    files: ['package.json', 'next.config.ts', 'server.ts', 'app/page.tsx', 'app/layout.tsx'],
    manifestContent: `{\n  "name": "storefront-next",\n  "dependencies": {\n    "next": "15.1.0",\n    "react": "19.0.0"\n  }\n}`,
    gitRepo: true,
    gitBranch: 'main',
    gitDirty: 1,
    recentCommits: [
      'c49f812 Upgrade checkout telemetry hooks',
      '9e21b04 Fix SSR hydration mismatch on cart drawer',
      '52da18e Add Playwright smoke suite',
    ],
    fingerprintKey: 'npm:storefront-next',
    sampleStderr: `Error: listen EADDRINUSE: address already in use 0.0.0.0:3000\n    at Server.setupListenHandle [as _listen2] (node:net:1908:16)\n    at Object.<anonymous> (/home/dev/storefront-next/server.ts:24:11)`,
    sampleCommand: 'npm run dev',
    sampleExitCode: 1,
  },
  {
    id: 'ml-service-fastapi',
    name: 'ml-service-fastapi',
    cwd: '/home/dev/ml-service-fastapi',
    files: ['pyproject.toml', 'requirements.txt', 'app/main.py', 'app/inference.py', 'tests/test_api.py'],
    manifestContent: `[project]\nname = "ml-service-fastapi"\nmodule = "app.main"\ndependencies = ["fastapi>=0.115", "uvicorn"]`,
    gitRepo: true,
    gitBranch: 'fix/batch-worker',
    gitDirty: 2,
    recentCommits: [
      'e70b33a Expose /healthz readiness endpoint',
      '66ac409 Pin numpy 2.1 wheel for Linux x64',
      '10df712 Add FastAPI batch scorer',
    ],
    fingerprintKey: 'python:ml-service-fastapi',
    sampleStderr: `Traceback (most recent call last):\n  File "/home/dev/ml-service-fastapi/app/main.py", line 19, in <module>\n    import uvicorn\nModuleNotFoundError: No module named 'uvicorn'`,
    sampleCommand: 'python3 -m uvicorn app.main:app',
    sampleExitCode: 1,
  },
  {
    id: 'brain-zsh',
    name: 'brain.zsh',
    cwd: '/home/dev/brain.zsh',
    files: [
      'brain.zsh',
      'terminal-os.zsh',
      'install.sh',
      'uninstall.sh',
      'core/detect.sh',
      'ai/router.zsh',
      'layouts/dev.kdl',
      'layouts/ops.kdl',
      'layouts/research.kdl',
    ],
    manifestContent: '# Zsh terminal OS layer — no package manifest',
    gitRepo: true,
    gitBranch: 'main',
    gitDirty: 0,
    recentCommits: [
      'f319c8e Harden Shoelace v2 WAL mode and risk checks',
      '91bc2a1 Add Zellij dev/ops/research KDL layouts',
      '40ea77b Implement lazy module loading under 30ms',
    ],
    fingerprintKey: 'git:brain.zsh',
    sampleStderr: `zsh: permission denied: ./install.sh`,
    sampleCommand: './install.sh',
    sampleExitCode: 126,
  },
  {
    id: 'home-global',
    name: '~/ (Global Mode)',
    cwd: '/home/dev',
    files: ['.zshrc', '.gitconfig', '.config/terminal-os'],
    manifestContent: '',
    gitRepo: false,
    gitBranch: '',
    gitDirty: 0,
    recentCommits: [],
    fingerprintKey: 'global:home',
    sampleStderr: `zsh: command not found: zellij`,
    sampleCommand: 'zellij list-sessions',
    sampleExitCode: 127,
  },
];

export function getPresetFingerprint(preset: WorkspacePreset): string {
  return computeProjectFingerprint(preset.fingerprintKey);
}
