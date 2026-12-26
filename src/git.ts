import { execFile } from 'node:child_process';

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface AuthorEntry {
  commits: number;
  name: string;
  email: string;
}

export class GitCommandError extends Error {
  readonly code: number | string | undefined;
  readonly stderr: string;
  readonly notFound: boolean;

  constructor(
    message: string,
    options?: {
      code?: number | string;
      stderr?: string;
      notFound?: boolean;
    }
  ) {
    super(message);
    this.name = 'GitCommandError';
    this.code = options?.code;
    this.stderr = options?.stderr ?? '';
    this.notFound = options?.notFound ?? false;
  }
}

export function execGit(
  args: readonly string[],
  cwd?: string
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      [...args],
      {
        cwd,
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          const errno = error as NodeJS.ErrnoException;
          if (errno.code === 'ENOENT') {
            reject(
              new GitCommandError('Git tidak ditemukan di sistem.', {
                code: 'ENOENT',
                stderr,
                notFound: true,
              })
            );
            return;
          }
          const exitCode = typeof error.code === 'number' ? error.code : 1;
          resolve({
            stdout: stdout ?? '',
            stderr: stderr ?? '',
            exitCode,
          });
          return;
        }
        resolve({
          stdout: stdout ?? '',
          stderr: stderr ?? '',
          exitCode: 0,
        });
      }
    );

    // Prevent commands like `git shortlog` on empty repos from hanging on stdin.
    child.stdin?.end();
  });
}

function stripTrailingNewline(value: string): string {
  return value.replace(/\r?\n$/, '');
}

export async function isGitAvailable(cwd?: string): Promise<boolean> {
  try {
    const result = await execGit(['--version'], cwd);
    return result.exitCode === 0;
  } catch (err) {
    if (err instanceof GitCommandError && err.notFound) {
      return false;
    }
    return false;
  }
}

export async function isGcmAvailable(cwd?: string): Promise<boolean> {
  try {
    const result = await execGit(['credential-manager', '--version'], cwd);
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

export async function getRepoRoot(cwd: string): Promise<string | null> {
  const result = await execGit(['rev-parse', '--show-toplevel'], cwd);
  if (result.exitCode !== 0) {
    return null;
  }
  const root = result.stdout.trim();
  return root.length > 0 ? root : null;
}

export async function getLocalConfig(
  repoRoot: string,
  key: string
): Promise<string | null> {
  const result = await execGit(['config', '--local', '--get', key], repoRoot);
  if (result.exitCode === 1) {
    return null;
  }
  if (result.exitCode !== 0) {
    throw new GitCommandError(
      `Gagal membaca konfigurasi lokal "${key}".`,
      { code: result.exitCode, stderr: result.stderr.trim() }
    );
  }
  return stripTrailingNewline(result.stdout);
}

export async function setLocalConfig(
  repoRoot: string,
  key: string,
  value: string
): Promise<void> {
  const result = await execGit(['config', '--local', key, value], repoRoot);
  if (result.exitCode !== 0) {
    throw new GitCommandError(
      `Gagal mengatur konfigurasi lokal "${key}".`,
      { code: result.exitCode, stderr: result.stderr.trim() }
    );
  }
}

export async function unsetLocalConfig(
  repoRoot: string,
  key: string
): Promise<void> {
  const result = await execGit(['config', '--local', '--unset', key], repoRoot);
  // Exit code 5 means the key does not exist; ignore per PRD section 8.
  if (result.exitCode === 0 || result.exitCode === 5) {
    return;
  }
  throw new GitCommandError(
    `Gagal menghapus konfigurasi lokal "${key}".`,
    { code: result.exitCode, stderr: result.stderr.trim() }
  );
}

export async function getRemoteUrl(
  repoRoot: string,
  name = 'origin'
): Promise<string | null> {
  const result = await execGit(['remote', 'get-url', name], repoRoot);
  if (result.exitCode !== 0) {
    return null;
  }
  const url = result.stdout.trim();
  return url.length > 0 ? url : null;
}

export async function getRemotePushUrlConfig(
  repoRoot: string,
  name = 'origin'
): Promise<string | null> {
  return getLocalConfig(repoRoot, `remote.${name}.pushurl`);
}

export async function setRemoteUrl(
  repoRoot: string,
  url: string,
  name = 'origin'
): Promise<void> {
  const result = await execGit(['remote', 'set-url', name, url], repoRoot);
  if (result.exitCode !== 0) {
    throw new GitCommandError(
      `Gagal mengubah URL remote "${name}".`,
      { code: result.exitCode, stderr: result.stderr.trim() }
    );
  }
}

export async function getCommitCount(repoRoot: string): Promise<number> {
  const result = await execGit(['rev-list', '--all', '--count'], repoRoot);
  if (result.exitCode !== 0) {
    return 0;
  }
  const count = Number.parseInt(result.stdout.trim(), 10);
  return Number.isNaN(count) ? 0 : count;
}

export async function getAuthors(repoRoot: string): Promise<AuthorEntry[]> {
  const count = await getCommitCount(repoRoot);
  if (count === 0) {
    return [];
  }
  const result = await execGit(['shortlog', '-sne', '--all'], repoRoot);
  if (result.exitCode !== 0) {
    throw new GitCommandError('Gagal membaca daftar author repo.', {
      code: result.exitCode,
      stderr: result.stderr.trim(),
    });
  }
  return parseShortlog(result.stdout);
}

export function parseShortlog(output: string): AuthorEntry[] {
  const entries: AuthorEntry[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const match = line.match(/^(\d+)\s+(.+?)\s+<([^>]*)>$/);
    if (match) {
      entries.push({
        commits: Number.parseInt(match[1], 10),
        name: match[2],
        email: match[3],
      });
    }
  }
  return entries;
}

export async function listGcmGithubAccounts(cwd?: string): Promise<string[]> {
  const result = await execGit(
    ['credential-manager', 'github', 'list'],
    cwd
  );
  if (result.exitCode !== 0) {
    throw new GitCommandError(
      'Gagal membaca daftar akun Git Credential Manager.',
      { code: result.exitCode, stderr: result.stderr.trim() }
    );
  }
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export async function logoutGcmGithubAccount(
  username: string,
  cwd?: string
): Promise<void> {
  const result = await execGit(
    ['credential-manager', 'github', 'logout', username],
    cwd
  );
  if (result.exitCode !== 0) {
    throw new GitCommandError(
      `Gagal logout akun "${username}" dari Git Credential Manager.`,
      { code: result.exitCode, stderr: result.stderr.trim() }
    );
  }
}

export async function loginGcmGithub(cwd?: string): Promise<void> {
  const result = await execGit(
    ['credential-manager', 'github', 'login'],
    cwd
  );
  if (result.exitCode !== 0) {
    throw new GitCommandError(
      'Gagal login ulang melalui Git Credential Manager.',
      { code: result.exitCode, stderr: result.stderr.trim() }
    );
  }
}
