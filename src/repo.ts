import {
  getLocalConfig,
  getRemotePushUrlConfig,
  getRemoteUrl,
  setLocalConfig,
  setRemoteUrl,
  unsetLocalConfig,
} from './git';

export const CONFIG_USER_NAME = 'user.name';
export const CONFIG_USER_EMAIL = 'user.email';
export const CONFIG_CREDENTIAL_USERNAME =
  'credential.https://github.com.username';
export const CONFIG_PUSH_ID = 'gitakun.pushid';
export const CONFIG_COMMIT_ID = 'gitakun.commitid';
export const CONFIG_ORIGIN_URL = 'remote.origin.url';
export const CONFIG_ORIGIN_PUSH_URL = 'remote.origin.pushurl';

export interface Account {
  id: string;
  label: string;
  username: string;
  name: string;
  email: string;
}

export interface RepoBackup {
  userName: string | null;
  userEmail: string | null;
  credentialUsername: string | null;
  originUrl: string | null;
  originPushUrl: string | null;
}

export interface RepoConfig {
  userName: string | null;
  userEmail: string | null;
  credentialUsername: string | null;
  pushId: string | null;
  commitId: string | null;
  originUrl: string | null;
  originPushUrl: string | null;
}

export type RemoteInfo =
  | { kind: 'none' }
  | {
      kind: 'github-https';
      owner: string;
      repo: string;
      url: string;
      hasEmbeddedUser: boolean;
      cleanUrl: string;
    }
  | {
      kind: 'github-ssh';
      owner: string;
      repo: string;
      url: string;
      httpsUrl: string;
    }
  | { kind: 'unsupported'; url: string };

export type DriftStatus =
  | { kind: 'unconfigured' }
  | { kind: 'ok' }
  | { kind: 'unknown-account'; missingPush: boolean; missingCommit: boolean }
  | { kind: 'drift'; reasons: string[] };

const GITHUB_HTTPS_RE =
  /^https:\/\/(?:([^/@]+)@)?github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i;
const GITHUB_SSH_SCP_RE = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i;
const GITHUB_SSH_URL_RE =
  /^ssh:\/\/git@github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i;

export function parseRemoteUrl(rawUrl: string | null): RemoteInfo {
  if (!rawUrl || rawUrl.trim().length === 0) {
    return { kind: 'none' };
  }
  const url = rawUrl.trim();

  const httpsMatch = url.match(GITHUB_HTTPS_RE);
  if (httpsMatch) {
    const embeddedUser = httpsMatch[1];
    const owner = httpsMatch[2];
    const repo = httpsMatch[3];
    const cleanUrl = stripHttpsUsername(url);
    return {
      kind: 'github-https',
      owner,
      repo,
      url,
      hasEmbeddedUser: Boolean(embeddedUser),
      cleanUrl,
    };
  }

  const sshScpMatch = url.match(GITHUB_SSH_SCP_RE);
  if (sshScpMatch) {
    const owner = sshScpMatch[1];
    const repo = sshScpMatch[2];
    return {
      kind: 'github-ssh',
      owner,
      repo,
      url,
      httpsUrl: `https://github.com/${owner}/${repo}.git`,
    };
  }

  const sshUrlMatch = url.match(GITHUB_SSH_URL_RE);
  if (sshUrlMatch) {
    const owner = sshUrlMatch[1];
    const repo = sshUrlMatch[2];
    return {
      kind: 'github-ssh',
      owner,
      repo,
      url,
      httpsUrl: `https://github.com/${owner}/${repo}.git`,
    };
  }

  return { kind: 'unsupported', url };
}

export function stripHttpsUsername(url: string): string {
  return url.replace(/^(https:\/\/)[^/@]+@(github\.com\/)/i, '$1$2');
}

export function matchesOwner(owner: string, username: string): boolean {
  return owner.toLowerCase() === username.toLowerCase();
}

export async function readRepoConfig(repoRoot: string): Promise<RepoConfig> {
  const [
    userName,
    userEmail,
    credentialUsername,
    pushId,
    commitId,
    originUrl,
    originPushUrl,
  ] = await Promise.all([
    getLocalConfig(repoRoot, CONFIG_USER_NAME),
    getLocalConfig(repoRoot, CONFIG_USER_EMAIL),
    getLocalConfig(repoRoot, CONFIG_CREDENTIAL_USERNAME),
    getLocalConfig(repoRoot, CONFIG_PUSH_ID),
    getLocalConfig(repoRoot, CONFIG_COMMIT_ID),
    getRemoteUrl(repoRoot, 'origin'),
    getRemotePushUrlConfig(repoRoot, 'origin'),
  ]);

  return {
    userName,
    userEmail,
    credentialUsername,
    pushId,
    commitId,
    originUrl,
    originPushUrl,
  };
}

export async function createBackup(repoRoot: string): Promise<RepoBackup> {
  const config = await readRepoConfig(repoRoot);
  return {
    userName: config.userName,
    userEmail: config.userEmail,
    credentialUsername: config.credentialUsername,
    originUrl: config.originUrl,
    originPushUrl: config.originPushUrl,
  };
}

async function setOrUnset(
  repoRoot: string,
  key: string,
  value: string | null
): Promise<void> {
  if (value === null) {
    await unsetLocalConfig(repoRoot, key);
  } else {
    await setLocalConfig(repoRoot, key, value);
  }
}

async function restoreSnapshot(
  repoRoot: string,
  snapshot: RepoConfig
): Promise<void> {
  await setOrUnset(repoRoot, CONFIG_USER_NAME, snapshot.userName);
  await setOrUnset(repoRoot, CONFIG_USER_EMAIL, snapshot.userEmail);
  await setOrUnset(
    repoRoot,
    CONFIG_CREDENTIAL_USERNAME,
    snapshot.credentialUsername
  );
  await setOrUnset(repoRoot, CONFIG_PUSH_ID, snapshot.pushId);
  await setOrUnset(repoRoot, CONFIG_COMMIT_ID, snapshot.commitId);

  if (snapshot.originUrl !== null) {
    await setRemoteUrl(repoRoot, snapshot.originUrl, 'origin');
  }
  await setOrUnset(repoRoot, CONFIG_ORIGIN_PUSH_URL, snapshot.originPushUrl);
}

export async function applyAccountToRepo(
  repoRoot: string,
  pushAccount: Account | null,
  commitAccount: Account,
  existingBackup: RepoBackup | null
): Promise<RepoBackup> {
  const previous = await readRepoConfig(repoRoot);
  const backup: RepoBackup = existingBackup ?? {
    userName: previous.userName,
    userEmail: previous.userEmail,
    credentialUsername: previous.credentialUsername,
    originUrl: previous.originUrl,
    originPushUrl: previous.originPushUrl,
  };

  try {
    await setLocalConfig(repoRoot, CONFIG_USER_NAME, commitAccount.name);
    await setLocalConfig(repoRoot, CONFIG_USER_EMAIL, commitAccount.email);
    await setLocalConfig(repoRoot, CONFIG_COMMIT_ID, commitAccount.id);

    if (pushAccount) {
      await setLocalConfig(
        repoRoot,
        CONFIG_CREDENTIAL_USERNAME,
        pushAccount.username
      );
      await setLocalConfig(repoRoot, CONFIG_PUSH_ID, pushAccount.id);

      const originInfo = parseRemoteUrl(previous.originUrl);
      if (originInfo.kind === 'github-https' && originInfo.hasEmbeddedUser) {
        await setRemoteUrl(repoRoot, originInfo.cleanUrl, 'origin');
      }

      const pushUrlInfo = parseRemoteUrl(previous.originPushUrl);
      if (pushUrlInfo.kind === 'github-https' && pushUrlInfo.hasEmbeddedUser) {
        await setLocalConfig(
          repoRoot,
          CONFIG_ORIGIN_PUSH_URL,
          pushUrlInfo.cleanUrl
        );
      }
    }

    return backup;
  } catch (err) {
    try {
      await restoreSnapshot(repoRoot, previous);
    } catch {
      // Preserve original error if rollback also fails.
    }
    throw err;
  }
}

export async function resetRepo(
  repoRoot: string,
  backup: RepoBackup
): Promise<void> {
  await setOrUnset(repoRoot, CONFIG_USER_NAME, backup.userName);
  await setOrUnset(repoRoot, CONFIG_USER_EMAIL, backup.userEmail);
  await setOrUnset(
    repoRoot,
    CONFIG_CREDENTIAL_USERNAME,
    backup.credentialUsername
  );
  await unsetLocalConfig(repoRoot, CONFIG_PUSH_ID);
  await unsetLocalConfig(repoRoot, CONFIG_COMMIT_ID);

  if (backup.originUrl !== null) {
    await setRemoteUrl(repoRoot, backup.originUrl, 'origin');
  } else {
    await unsetLocalConfig(repoRoot, CONFIG_ORIGIN_URL);
  }
  await setOrUnset(repoRoot, CONFIG_ORIGIN_PUSH_URL, backup.originPushUrl);
}

export function checkConfigDrift(
  config: RepoConfig,
  pushAccount: Account | undefined,
  commitAccount: Account | undefined,
  options?: { checkPush?: boolean }
): DriftStatus {
  const checkPush = options?.checkPush ?? true;
  if (!config.pushId && !config.commitId) {
    return { kind: 'unconfigured' };
  }

  const missingPush = Boolean(config.pushId && !pushAccount);
  const missingCommit = Boolean(config.commitId && !commitAccount);
  if (missingPush || missingCommit) {
    return { kind: 'unknown-account', missingPush, missingCommit };
  }

  const reasons: string[] = [];

  if (commitAccount) {
    if (config.userName !== commitAccount.name) {
      reasons.push(
        `user.name berbeda (repo: "${config.userName ?? '-'}", akun: "${commitAccount.name}")`
      );
    }
    if (config.userEmail !== commitAccount.email) {
      reasons.push(
        `user.email berbeda (repo: "${config.userEmail ?? '-'}", akun: "${commitAccount.email}")`
      );
    }
  }

  if (checkPush && pushAccount) {
    if (config.credentialUsername !== pushAccount.username) {
      reasons.push(
        `username push berbeda (repo: "${config.credentialUsername ?? '-'}", akun: "${pushAccount.username}")`
      );
    }
  }

  if (reasons.length > 0) {
    return { kind: 'drift', reasons };
  }

  return { kind: 'ok' };
}
