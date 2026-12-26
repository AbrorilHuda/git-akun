import * as vscode from 'vscode';
import {
  AccountInput,
  validateCommitName,
  validateEmail,
  validateLabel,
  validateUsername,
} from './accounts';
import type { AuthorEntry } from './git';
import type { Account, DriftStatus, RemoteInfo } from './repo';

export type StatusBarState =
  | { kind: 'hidden' }
  | { kind: 'no-git' }
  | { kind: 'untrusted' }
  | { kind: 'no-accounts' }
  | { kind: 'unsupported-remote'; url: string }
  | { kind: 'ssh-remote'; owner: string; repo: string }
  | { kind: 'unconfigured'; owner?: string }
  | {
      kind: 'configured';
      pushAccount: Account | undefined;
      commitAccount: Account | undefined;
      drift: DriftStatus;
    };

export class GitAkunStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100
    );
    this.item.name = 'Git Akun';
    this.item.command = 'gitAkun.switch';
  }

  update(state: StatusBarState): void {
    this.item.backgroundColor = undefined;

    switch (state.kind) {
      case 'hidden':
        this.item.hide();
        return;

      case 'no-git':
        this.item.text = '$(error) Git tidak ditemukan';
        this.item.tooltip =
          'Git tidak ditemukan di sistem. Klik untuk melihat panduan.';
        this.item.command = 'gitAkun.switch';
        this.item.backgroundColor = new vscode.ThemeColor(
          'statusBarItem.errorBackground'
        );
        this.item.show();
        return;

      case 'untrusted':
        this.item.text = '$(shield) Git Akun: Tidak dipercaya';
        this.item.tooltip =
          'Workspace belum dipercaya. Git Akun tidak menjalankan perintah Git.';
        this.item.command = 'gitAkun.switch';
        this.item.show();
        return;

      case 'no-accounts':
        this.item.text = '$(account) Tambah akun Git';
        this.item.tooltip = 'Belum ada akun tersimpan. Klik untuk menambah akun.';
        this.item.command = 'gitAkun.addAccount';
        this.item.show();
        return;

      case 'unsupported-remote':
        this.item.text = '$(circle-slash) Git Akun: Remote tidak didukung';
        this.item.tooltip = `Remote "${state.url}" bukan github.com dan belum didukung.`;
        this.item.command = 'gitAkun.switch';
        this.item.show();
        return;

      case 'ssh-remote':
        this.item.text = '$(warning) Git Akun: Remote SSH';
        this.item.tooltip = `Origin ${state.owner}/${state.repo} memakai SSH. Klik untuk opsi ubah ke HTTPS.`;
        this.item.command = 'gitAkun.switch';
        this.item.backgroundColor = new vscode.ThemeColor(
          'statusBarItem.warningBackground'
        );
        this.item.show();
        return;

      case 'unconfigured':
        this.item.text = '$(account) Pilih akun';
        this.item.tooltip = state.owner
          ? `Pemilik repo: ${state.owner}. Klik untuk memilih akun.`
          : 'Klik untuk memilih akun Git untuk repo ini.';
        this.item.command = 'gitAkun.switch';
        this.item.show();
        return;

      case 'configured': {
        this.item.command = 'gitAkun.switch';
        const { pushAccount, commitAccount, drift } = state;

        if (drift.kind === 'unknown-account') {
          this.item.text = '$(warning) Git Akun: akun tidak dikenal';
          this.item.tooltip =
            'Akun yang dipilih sebelumnya sudah dihapus. Klik untuk memilih akun lain.';
          this.item.backgroundColor = new vscode.ThemeColor(
            'statusBarItem.warningBackground'
          );
          this.item.show();
          return;
        }

        const label = formatAccountLabel(pushAccount, commitAccount);
        if (drift.kind === 'drift') {
          this.item.text = `$(warning) ${label}`;
          this.item.tooltip = `Konfigurasi repo berbeda:\n${drift.reasons.join('\n')}\nKlik untuk menerapkan ulang atau ganti akun.`;
          this.item.backgroundColor = new vscode.ThemeColor(
            'statusBarItem.warningBackground'
          );
        } else {
          this.item.text = `$(account) ${label}`;
          const lines: string[] = [];
          if (pushAccount) {
            lines.push(`Push: ${pushAccount.label} (@${pushAccount.username})`);
          }
          if (commitAccount) {
            lines.push(
              `Commit: ${commitAccount.label} (${commitAccount.name} <${commitAccount.email}>)`
            );
          }
          lines.push('Klik untuk ganti akun.');
          this.item.tooltip = lines.join('\n');
        }
        this.item.show();
      }
    }
  }

  dispose(): void {
    this.item.dispose();
  }
}

export function formatAccountLabel(
  pushAccount: Account | undefined,
  commitAccount: Account | undefined
): string {
  if (pushAccount && commitAccount) {
    if (pushAccount.id === commitAccount.id) {
      return pushAccount.label;
    }
    return `Push: ${pushAccount.label} / Commit: ${commitAccount.label}`;
  }
  if (commitAccount) {
    return commitAccount.label;
  }
  if (pushAccount) {
    return `Push: ${pushAccount.label}`;
  }
  return 'Pilih akun';
}

export async function promptAccountForm(
  existing: readonly Account[],
  initial?: Account
): Promise<AccountInput | undefined> {
  const excludeId = initial?.id;
  const label = await vscode.window.showInputBox({
    title: initial ? 'Ubah Akun (1/4)' : 'Tambah Akun (1/4)',
    prompt: 'Label akun (mis. Pribadi, Kerja)',
    value: initial?.label ?? '',
    ignoreFocusOut: true,
    validateInput: (val) => validateLabel(val, existing, excludeId) ?? undefined,
  });
  if (label === undefined) {
    return undefined;
  }

  const username = await vscode.window.showInputBox({
    title: initial ? 'Ubah Akun (2/4)' : 'Tambah Akun (2/4)',
    prompt: 'Username GitHub (tanpa @)',
    value: initial?.username ?? '',
    ignoreFocusOut: true,
    validateInput: (val) =>
      validateUsername(val, existing, excludeId) ?? undefined,
  });
  if (username === undefined) {
    return undefined;
  }

  const name = await vscode.window.showInputBox({
    title: initial ? 'Ubah Akun (3/4)' : 'Tambah Akun (3/4)',
    prompt: 'Nama author commit (user.name)',
    value: initial?.name ?? '',
    ignoreFocusOut: true,
    validateInput: (val) => validateCommitName(val) ?? undefined,
  });
  if (name === undefined) {
    return undefined;
  }

  const email = await vscode.window.showInputBox({
    title: initial ? 'Ubah Akun (4/4)' : 'Tambah Akun (4/4)',
    prompt: 'Email author commit (user.email)',
    value: initial?.email ?? '',
    ignoreFocusOut: true,
    validateInput: (val) => validateEmail(val) ?? undefined,
  });
  if (email === undefined) {
    return undefined;
  }

  return { label, username, name, email };
}

export async function pickAccount(
  accounts: readonly Account[],
  options: {
    title: string;
    placeholder: string;
    defaultAccountId?: string;
    extraItems?: { label: string; description?: string; action: string }[];
  }
): Promise<
  | { kind: 'account'; account: Account }
  | { kind: 'action'; action: string }
  | undefined
> {
  interface Item extends vscode.QuickPickItem {
    account?: Account;
    action?: string;
  }

  const items: Item[] = accounts.map((acc) => ({
    label:
      acc.id === options.defaultAccountId
        ? `$(check) ${acc.label}`
        : `$(account) ${acc.label}`,
    description: `@${acc.username}`,
    detail: `${acc.name} <${acc.email}>`,
    account: acc,
  }));

  if (options.extraItems && options.extraItems.length > 0) {
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    for (const extra of options.extraItems) {
      items.push({
        label: extra.label,
        description: extra.description,
        action: extra.action,
      });
    }
  }

  const picked = await vscode.window.showQuickPick(items, {
    title: options.title,
    placeHolder: options.placeholder,
    matchOnDescription: true,
    matchOnDetail: true,
  });

  if (!picked) {
    return undefined;
  }
  if (picked.account) {
    return { kind: 'account', account: picked.account };
  }
  if (picked.action) {
    return { kind: 'action', action: picked.action };
  }
  return undefined;
}

export async function confirmAction(
  message: string,
  detail: string,
  confirmLabel: string
): Promise<boolean> {
  const choice = await vscode.window.showWarningMessage(
    message,
    { modal: true, detail },
    confirmLabel
  );
  return choice === confirmLabel;
}

export async function showGitNotFoundMessage(): Promise<void> {
  const action = await vscode.window.showErrorMessage(
    'Git tidak ditemukan di sistem. Pasang Git terlebih dahulu untuk memakai Git Akun.',
    'Buka git-scm.com'
  );
  if (action === 'Buka git-scm.com') {
    await vscode.env.openExternal(vscode.Uri.parse('https://git-scm.com/'));
  }
}

export async function promptConvertSshToHttps(
  remote: Extract<RemoteInfo, { kind: 'github-ssh' }>
): Promise<boolean> {
  return confirmAction(
    'Remote origin memakai SSH yang belum didukung.',
    `Ubah URL origin dari:\n${remote.url}\nmenjadi:\n${remote.httpsUrl}?`,
    'Ubah ke HTTPS'
  );
}

export async function showRepoInfoQuickPick(info: {
  repoRoot: string;
  owner: string | null;
  repoName: string | null;
  pushAccount: Account | undefined;
  commitAccount: Account | undefined;
  authors: AuthorEntry[];
}): Promise<void> {
  const items: vscode.QuickPickItem[] = [
    { label: 'Ringkasan Repo', kind: vscode.QuickPickItemKind.Separator },
    {
      label: info.owner && info.repoName
        ? `$(repo) ${info.owner}/${info.repoName}`
        : '$(repo) Tanpa remote origin GitHub',
      description: info.repoRoot,
    },
    {
      label: info.pushAccount
        ? `$(cloud-upload) Akun push: ${info.pushAccount.label}`
        : '$(cloud-upload) Akun push: Belum diatur',
      description: info.pushAccount ? `@${info.pushAccount.username}` : undefined,
    },
    {
      label: info.commitAccount
        ? `$(git-commit) Akun commit: ${info.commitAccount.label}`
        : '$(git-commit) Akun commit: Belum diatur',
      description: info.commitAccount
        ? `${info.commitAccount.name} <${info.commitAccount.email}>`
        : undefined,
    },
    {
      label: `Daftar Author (${info.authors.length})`,
      kind: vscode.QuickPickItemKind.Separator,
    },
  ];

  if (info.authors.length === 0) {
    items.push({
      label: '$(info) Belum ada commit pada repo ini',
      description: 'Daftar author kosong',
    });
  } else {
    for (const author of info.authors) {
      items.push({
        label: `$(person) ${author.name}`,
        description: `${author.commits} commit`,
        detail: author.email,
      });
    }
  }

  await vscode.window.showQuickPick(items, {
    title: 'Git Akun: Info Repo',
    placeHolder: 'Tekan Esc untuk menutup',
    matchOnDescription: true,
    matchOnDetail: true,
  });
}
