import * as path from 'node:path';
import * as vscode from 'vscode';
import { AccountStore } from './accounts';
import {
  getAuthors,
  getRepoRoot,
  isGcmAvailable,
  isGitAvailable,
  listGcmGithubAccounts,
  loginGcmGithub,
  logoutGcmGithubAccount,
  setRemoteUrl,
} from './git';
import {
  Account,
  RepoBackup,
  RepoConfig,
  applyAccountToRepo,
  checkConfigDrift,
  matchesOwner,
  parseRemoteUrl,
  readRepoConfig,
  resetRepo,
} from './repo';
import {
  GitAkunStatusBar,
  confirmAction,
  pickAccount,
  promptAccountForm,
  promptConvertSshToHttps,
  showGitNotFoundMessage,
  showRepoInfoQuickPick,
} from './ui';

const BACKUPS_STORAGE_KEY = 'gitAkun.repoBackups';
const SUGGESTED_REPOS_STORAGE_KEY = 'gitAkun.suggestedRepos';

type BackupMap = Record<string, RepoBackup>;

interface ActiveRepoContext {
  repoRoot: string;
  config: RepoConfig;
}

export function activate(context: vscode.ExtensionContext): void {
  const accounts = new AccountStore(context.globalState);
  const statusBar = new GitAkunStatusBar();
  context.subscriptions.push(statusBar);

  let gitAvailable: boolean | undefined;
  let gcmAvailable: boolean | undefined;
  let refreshSeq = 0;
  const shownDriftWarnings = new Set<string>();

  const getSuggestedRepos = (): string[] => {
    const raw = context.globalState.get<string[]>(SUGGESTED_REPOS_STORAGE_KEY);
    return Array.isArray(raw) ? [...raw] : [];
  };

  const markRepoSuggested = async (repoRoot: string): Promise<void> => {
    const list = getSuggestedRepos();
    if (!list.includes(repoRoot)) {
      list.push(repoRoot);
      await context.globalState.update(SUGGESTED_REPOS_STORAGE_KEY, list);
    }
  };

  const getBackups = (): BackupMap => {
    const raw = context.globalState.get<BackupMap>(BACKUPS_STORAGE_KEY);
    return raw && typeof raw === 'object' ? { ...raw } : {};
  };

  const setBackup = async (
    repoRoot: string,
    backup: RepoBackup
  ): Promise<void> => {
    const backups = getBackups();
    backups[repoRoot] = backup;
    await context.globalState.update(BACKUPS_STORAGE_KEY, backups);
  };

  const deleteBackup = async (repoRoot: string): Promise<void> => {
    const backups = getBackups();
    delete backups[repoRoot];
    await context.globalState.update(BACKUPS_STORAGE_KEY, backups);
  };

  const ensureTooling = async (): Promise<{
    git: boolean;
    gcm: boolean;
  }> => {
    if (gitAvailable === undefined) {
      gitAvailable = await isGitAvailable();
    }
    if (!gitAvailable) {
      return { git: false, gcm: false };
    }
    if (gcmAvailable === undefined) {
      gcmAvailable = await isGcmAvailable();
    }
    return { git: true, gcm: gcmAvailable };
  };

  const resolveActiveFolder = (): string | undefined => {
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme === 'file') {
      return path.dirname(editor.document.uri.fsPath);
    }
    const folders = vscode.workspace.workspaceFolders;
    if (folders && folders.length > 0) {
      return folders[0].uri.fsPath;
    }
    return undefined;
  };

  const resolveActiveRepo = async (): Promise<ActiveRepoContext | null> => {
    const folder = resolveActiveFolder();
    if (!folder) {
      return null;
    }
    const repoRoot = await getRepoRoot(folder);
    if (!repoRoot) {
      return null;
    }
    const config = await readRepoConfig(repoRoot);
    return { repoRoot, config };
  };

  const refreshStatusBar = async (): Promise<void> => {
    const seq = ++refreshSeq;

    if (!vscode.workspace.isTrusted) {
      statusBar.update({ kind: 'untrusted' });
      return;
    }

    const tools = await ensureTooling();
    if (seq !== refreshSeq) {
      return;
    }
    if (!tools.git) {
      statusBar.update({ kind: 'no-git' });
      return;
    }

    const repo = await resolveActiveRepo();
    if (seq !== refreshSeq) {
      return;
    }
    if (!repo) {
      statusBar.update({ kind: 'hidden' });
      return;
    }

    const remote = parseRemoteUrl(repo.config.originUrl);
    if (remote.kind === 'unsupported') {
      statusBar.update({ kind: 'unsupported-remote', url: remote.url });
      return;
    }
    if (remote.kind === 'github-ssh') {
      statusBar.update({
        kind: 'ssh-remote',
        owner: remote.owner,
        repo: remote.repo,
      });
      return;
    }

    const allAccounts = accounts.list();
    if (allAccounts.length === 0) {
      statusBar.update({ kind: 'no-accounts' });
      return;
    }

    if (!repo.config.pushId && !repo.config.commitId) {
      const owner = remote.kind === 'github-https' ? remote.owner : undefined;
      statusBar.update({
        kind: 'unconfigured',
        owner,
      });
      if (owner) {
        void maybeSuggestAccount(repo.repoRoot, owner, allAccounts, tools.gcm);
      }
      return;
    }

    const pushAccount = repo.config.pushId
      ? accounts.getById(repo.config.pushId)
      : undefined;
    const commitAccount = repo.config.commitId
      ? accounts.getById(repo.config.commitId)
      : undefined;
    const drift = checkConfigDrift(repo.config, pushAccount, commitAccount, {
      checkPush: tools.gcm,
    });

    statusBar.update({
      kind: 'configured',
      pushAccount,
      commitAccount,
      drift,
    });

    if (drift.kind === 'drift') {
      void maybeWarnDrift(
        repo.repoRoot,
        pushAccount ?? null,
        commitAccount,
        drift.reasons,
        tools.gcm
      );
    }
  };

  const maybeSuggestAccount = async (
    repoRoot: string,
    owner: string,
    allAccounts: readonly Account[],
    gcmOk: boolean
  ): Promise<void> => {
    if (getSuggestedRepos().includes(repoRoot)) {
      return;
    }
    const matching = allAccounts.filter((acc) =>
      matchesOwner(owner, acc.username)
    );
    if (matching.length !== 1) {
      return;
    }
    await markRepoSuggested(repoRoot);
    const suggested = matching[0];
    const choice = await vscode.window.showInformationMessage(
      `Pemilik repo "${owner}" cocok dengan akun "${suggested.label}" (@${suggested.username}). Gunakan akun ini?`,
      'Terapkan',
      'Pilih lain',
      'Abaikan'
    );
    if (choice === 'Terapkan') {
      const existingBackup = getBackups()[repoRoot] ?? null;
      try {
        const backup = await applyAccountToRepo(
          repoRoot,
          gcmOk ? suggested : null,
          suggested,
          existingBackup
        );
        if (!existingBackup) {
          await setBackup(repoRoot, backup);
        }
        vscode.window.showInformationMessage(
          `Akun repo diatur ke ${suggested.label}.`
        );
        await refreshStatusBar();
      } catch (err) {
        vscode.window.showErrorMessage(
          err instanceof Error ? err.message : 'Gagal menerapkan akun.'
        );
      }
    } else if (choice === 'Pilih lain') {
      await switchCommand();
    }
  };

  const maybeWarnDrift = async (
    repoRoot: string,
    pushAccount: Account | null,
    commitAccount: Account | undefined,
    reasons: string[],
    gcmOk: boolean
  ): Promise<void> => {
    const key = `${repoRoot}|${reasons.join(';')}`;
    if (shownDriftWarnings.has(key)) {
      return;
    }
    shownDriftWarnings.add(key);

    const action = await vscode.window.showWarningMessage(
      `Konfigurasi Git repo berbeda dari akun pilihan: ${reasons.join('; ')}.`,
      'Terapkan ulang',
      'Pilih akun lain'
    );
    if (action === 'Terapkan ulang' && commitAccount) {
      const existingBackup = getBackups()[repoRoot] ?? null;
      try {
        const backup = await applyAccountToRepo(
          repoRoot,
          gcmOk ? pushAccount : null,
          commitAccount,
          existingBackup
        );
        if (!existingBackup) {
          await setBackup(repoRoot, backup);
        }
        shownDriftWarnings.delete(key);
        vscode.window.showInformationMessage(
          'Konfigurasi akun berhasil diterapkan ulang.'
        );
        await refreshStatusBar();
      } catch (err) {
        vscode.window.showErrorMessage(
          err instanceof Error ? err.message : 'Gagal menerapkan ulang akun.'
        );
      }
    } else if (action === 'Pilih akun lain') {
      await switchCommand();
    }
  };

  const addAccountCommand = async (): Promise<Account | undefined> => {
    const input = await promptAccountForm(accounts.list());
    if (!input) {
      return undefined;
    }
    try {
      const created = await accounts.add(input);
      vscode.window.showInformationMessage(
        `Akun "${created.label}" (@${created.username}) berhasil ditambahkan.`
      );
      await refreshStatusBar();
      return created;
    } catch (err) {
      vscode.window.showErrorMessage(
        err instanceof Error ? err.message : 'Gagal menambahkan akun.'
      );
      return undefined;
    }
  };

  const manageAccountsCommand = async (): Promise<void> => {
    const list = accounts.list();
    if (list.length === 0) {
      const action = await vscode.window.showInformationMessage(
        'Belum ada akun tersimpan.',
        'Tambah Akun'
      );
      if (action === 'Tambah Akun') {
        await addAccountCommand();
      }
      return;
    }

    const picked = await pickAccount(list, {
      title: 'Git Akun: Kelola Akun',
      placeholder: 'Pilih akun untuk diubah atau dihapus',
      extraItems: [
        { label: '$(add) Tambah akun baru', action: 'add' },
      ],
    });
    if (!picked) {
      return;
    }
    if (picked.kind === 'action' && picked.action === 'add') {
      await addAccountCommand();
      return;
    }
    if (picked.kind !== 'account') {
      return;
    }

    const target = picked.account;
    const action = await vscode.window.showQuickPick(
      [
        { label: '$(edit) Ubah akun', id: 'edit' },
        { label: '$(trash) Hapus akun', id: 'delete' },
      ],
      {
        title: `Kelola: ${target.label} (@${target.username})`,
        placeHolder: 'Pilih tindakan',
      }
    );
    if (!action) {
      return;
    }

    if (action.id === 'edit') {
      const input = await promptAccountForm(accounts.list(), target);
      if (!input) {
        return;
      }
      try {
        const updated = await accounts.update(target.id, input);
        vscode.window.showInformationMessage(
          `Akun "${updated.label}" diperbarui. Repo yang memakainya akan ditandai ⚠️ sampai diterapkan ulang.`
        );
        await refreshStatusBar();
      } catch (err) {
        vscode.window.showErrorMessage(
          err instanceof Error ? err.message : 'Gagal memperbarui akun.'
        );
      }
      return;
    }

    if (action.id === 'delete') {
      const confirmed = await confirmAction(
        `Hapus akun "${target.label}" (@${target.username})?`,
        'Konfigurasi repo yang sudah ada tidak akan diubah. Repo tersebut akan menampilkan "akun tidak dikenal".',
        'Hapus'
      );
      if (!confirmed) {
        return;
      }
      await accounts.remove(target.id);
      vscode.window.showInformationMessage(`Akun "${target.label}" dihapus.`);
      await refreshStatusBar();
    }
  };

  const switchCommand = async (): Promise<void> => {
    if (!vscode.workspace.isTrusted) {
      vscode.window.showWarningMessage(
        'Workspace belum dipercaya. Git Akun tidak menjalankan perintah Git.'
      );
      return;
    }

    const tools = await ensureTooling();
    if (!tools.git) {
      await showGitNotFoundMessage();
      return;
    }

    const repo = await resolveActiveRepo();
    if (!repo) {
      vscode.window.showInformationMessage(
        'Folder aktif bukan repository Git.'
      );
      return;
    }

    const remote = parseRemoteUrl(repo.config.originUrl);
    if (remote.kind === 'unsupported') {
      vscode.window.showWarningMessage(
        `Remote "${remote.url}" bukan github.com dan belum didukung.`
      );
      return;
    }
    if (remote.kind === 'github-ssh') {
      const convert = await promptConvertSshToHttps(remote);
      if (!convert) {
        return;
      }
      try {
        await setRemoteUrl(repo.repoRoot, remote.httpsUrl, 'origin');
        vscode.window.showInformationMessage(
          `URL origin diubah ke ${remote.httpsUrl}.`
        );
        await refreshStatusBar();
      } catch (err) {
        vscode.window.showErrorMessage(
          err instanceof Error ? err.message : 'Gagal mengubah URL origin.'
        );
        return;
      }
    }

    const list = accounts.list();
    if (list.length === 0) {
      await addAccountCommand();
      return;
    }

    let pushAccount: Account | null = null;
    if (tools.gcm) {
      const pushPick = await pickAccount(list, {
        title: 'Pilih Akun Repo (1/2): Akun Push',
        placeholder: 'Pilih akun untuk push, pull, dan fetch',
        defaultAccountId: repo.config.pushId ?? undefined,
        extraItems: [
          { label: '$(add) Tambah akun baru', action: 'add' },
          { label: '$(settings-gear) Kelola akun (ubah / hapus)', action: 'manage' },
          { label: '$(info) Info repo', action: 'info' },
          { label: '$(key) Perbaiki login', action: 'fixLogin' },
        ],
      });
      if (!pushPick) {
        return;
      }
      if (pushPick.kind === 'action') {
        if (pushPick.action === 'add') {
          await addAccountCommand();
        } else if (pushPick.action === 'manage') {
          await manageAccountsCommand();
        } else if (pushPick.action === 'info') {
          await repoInfoCommand();
        } else if (pushPick.action === 'fixLogin') {
          await fixLoginCommand();
        }
        return;
      }
      pushAccount = pushPick.account;
    } else {
      vscode.window.showWarningMessage(
        'Git Credential Manager (GCM) tidak ditemukan. Fitur akun push dinonaktifkan; hanya akun commit yang diatur.'
      );
    }

    const commitPick = await pickAccount(list, {
      title: tools.gcm
        ? 'Pilih Akun Repo (2/2): Akun Commit'
        : 'Pilih Akun Commit',
      placeholder: pushAccount
        ? `Pilih akun commit (bawaan: ${pushAccount.label})`
        : 'Pilih akun untuk author commit baru',
      defaultAccountId: pushAccount?.id ?? repo.config.commitId ?? undefined,
      extraItems: tools.gcm
        ? [{ label: '$(add) Tambah akun baru', action: 'add' }]
        : [
            { label: '$(add) Tambah akun baru', action: 'add' },
            { label: '$(settings-gear) Kelola akun (ubah / hapus)', action: 'manage' },
            { label: '$(info) Info repo', action: 'info' },
          ],
    });
    if (!commitPick) {
      return;
    }
    if (commitPick.kind === 'action') {
      if (commitPick.action === 'add') {
        await addAccountCommand();
      } else if (commitPick.action === 'manage') {
        await manageAccountsCommand();
      } else if (commitPick.action === 'info') {
        await repoInfoCommand();
      }
      return;
    }
    if (commitPick.kind !== 'account') {
      return;
    }

    const commitAccount = commitPick.account;
    const existingBackup = getBackups()[repo.repoRoot] ?? null;

    try {
      const backup = await applyAccountToRepo(
        repo.repoRoot,
        pushAccount,
        commitAccount,
        existingBackup
      );
      if (!existingBackup) {
        await setBackup(repo.repoRoot, backup);
      }
      const summary =
        pushAccount && pushAccount.id !== commitAccount.id
          ? `Push: ${pushAccount.label} / Commit: ${commitAccount.label}`
          : commitAccount.label;
      vscode.window.showInformationMessage(`Akun repo diatur ke ${summary}.`);
      await refreshStatusBar();
    } catch (err) {
      vscode.window.showErrorMessage(
        err instanceof Error
          ? `Gagal menerapkan akun (config dikembalikan): ${err.message}`
          : 'Gagal menerapkan akun.'
      );
    }
  };

  const repoInfoCommand = async (): Promise<void> => {
    if (!vscode.workspace.isTrusted) {
      vscode.window.showWarningMessage(
        'Workspace belum dipercaya. Git Akun tidak menjalankan perintah Git.'
      );
      return;
    }

    const tools = await ensureTooling();
    if (!tools.git) {
      await showGitNotFoundMessage();
      return;
    }

    const repo = await resolveActiveRepo();
    if (!repo) {
      vscode.window.showInformationMessage(
        'Folder aktif bukan repository Git.'
      );
      return;
    }

    const remote = parseRemoteUrl(repo.config.originUrl);
    const owner =
      remote.kind === 'github-https' || remote.kind === 'github-ssh'
        ? remote.owner
        : null;
    const repoName =
      remote.kind === 'github-https' || remote.kind === 'github-ssh'
        ? remote.repo
        : null;

    const pushAccount = repo.config.pushId
      ? accounts.getById(repo.config.pushId)
      : undefined;
    const commitAccount = repo.config.commitId
      ? accounts.getById(repo.config.commitId)
      : undefined;

    try {
      const authors = await getAuthors(repo.repoRoot);
      await showRepoInfoQuickPick({
        repoRoot: repo.repoRoot,
        owner,
        repoName,
        pushAccount,
        commitAccount,
        authors,
      });
    } catch (err) {
      vscode.window.showErrorMessage(
        err instanceof Error ? err.message : 'Gagal membaca info repo.'
      );
    }
  };

  const fixLoginCommand = async (): Promise<void> => {
    if (!vscode.workspace.isTrusted) {
      vscode.window.showWarningMessage(
        'Workspace belum dipercaya. Git Akun tidak menjalankan perintah Git.'
      );
      return;
    }

    const tools = await ensureTooling();
    if (!tools.git) {
      await showGitNotFoundMessage();
      return;
    }
    if (!tools.gcm) {
      vscode.window.showWarningMessage(
        'Git Credential Manager (GCM) tidak ditemukan. Fitur perbaiki login dinonaktifkan.'
      );
      return;
    }

    const repo = await resolveActiveRepo();
    if (!repo) {
      vscode.window.showInformationMessage(
        'Folder aktif bukan repository Git.'
      );
      return;
    }

    const pushAccount = repo.config.pushId
      ? accounts.getById(repo.config.pushId)
      : undefined;
    if (!pushAccount) {
      vscode.window.showInformationMessage(
        'Akun push repo ini belum diatur. Pilih akun terlebih dahulu.'
      );
      return;
    }

    const confirmed = await confirmAction(
      `Perbaiki login GitHub untuk "${pushAccount.label}" (@${pushAccount.username})?`,
      `Akun "@${pushAccount.username}" akan di-logout dari Git Credential Manager lalu login ulang. Pastikan akun yang aktif di browser adalah "@${pushAccount.username}".`,
      'Logout & Login Ulang'
    );
    if (!confirmed) {
      return;
    }

    try {
      const gcmAccounts = await listGcmGithubAccounts(repo.repoRoot);
      const isLoggedIn = gcmAccounts.some(
        (u) => u.toLowerCase() === pushAccount.username.toLowerCase()
      );
      if (isLoggedIn) {
        await logoutGcmGithubAccount(pushAccount.username, repo.repoRoot);
      }
      await loginGcmGithub(repo.repoRoot);
      vscode.window.showInformationMessage(
        `Login ulang Git Credential Manager selesai untuk @${pushAccount.username}.`
      );
    } catch (err) {
      vscode.window.showErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbaiki login GCM.'
      );
    }
  };

  const resetCommand = async (): Promise<void> => {
    if (!vscode.workspace.isTrusted) {
      vscode.window.showWarningMessage(
        'Workspace belum dipercaya. Git Akun tidak menjalankan perintah Git.'
      );
      return;
    }

    const tools = await ensureTooling();
    if (!tools.git) {
      await showGitNotFoundMessage();
      return;
    }

    const repo = await resolveActiveRepo();
    if (!repo) {
      vscode.window.showInformationMessage(
        'Folder aktif bukan repository Git.'
      );
      return;
    }

    const backup = getBackups()[repo.repoRoot];
    if (!backup) {
      vscode.window.showInformationMessage(
        'Repo ini belum memiliki cadangan konfigurasi dari Git Akun.'
      );
      return;
    }

    const confirmed = await confirmAction(
      'Reset konfigurasi Git repo ini?',
      'user.name, user.email, credential username, dan URL remote akan dikembalikan seperti sebelum diatur Git Akun.',
      'Reset'
    );
    if (!confirmed) {
      return;
    }

    try {
      await resetRepo(repo.repoRoot, backup);
      await deleteBackup(repo.repoRoot);
      vscode.window.showInformationMessage(
        'Konfigurasi repo berhasil dikembalikan seperti semula.'
      );
      await refreshStatusBar();
    } catch (err) {
      vscode.window.showErrorMessage(
        err instanceof Error ? err.message : 'Gagal mereset konfigurasi repo.'
      );
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('gitAkun.addAccount', addAccountCommand),
    vscode.commands.registerCommand(
      'gitAkun.manageAccounts',
      manageAccountsCommand
    ),
    vscode.commands.registerCommand('gitAkun.switch', switchCommand),
    vscode.commands.registerCommand('gitAkun.repoInfo', repoInfoCommand),
    vscode.commands.registerCommand('gitAkun.fixLogin', fixLoginCommand),
    vscode.commands.registerCommand('gitAkun.reset', resetCommand),
    vscode.window.onDidChangeActiveTextEditor(() => {
      void refreshStatusBar();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void refreshStatusBar();
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      void refreshStatusBar();
    })
  );

  void refreshStatusBar();
}

export function deactivate(): void {
  // Nothing to clean up beyond registered disposables.
}
