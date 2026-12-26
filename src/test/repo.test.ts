import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  execGit,
  getAuthors,
  getCommitCount,
  getLocalConfig,
  getRepoRoot,
  parseShortlog,
  setLocalConfig,
  setRemoteUrl,
  unsetLocalConfig,
} from '../git';
import {
  Account,
  applyAccountToRepo,
  checkConfigDrift,
  matchesOwner,
  parseRemoteUrl,
  readRepoConfig,
  resetRepo,
  stripHttpsUsername,
} from '../repo';

const accountA: Account = {
  id: 'id-a',
  label: 'Akun A',
  username: 'UserA',
  name: 'User A',
  email: 'a@example.com',
};

const accountB: Account = {
  id: 'id-b',
  label: 'Akun B',
  username: 'UserB',
  name: 'User B',
  email: 'b@example.com',
};

async function withTempRepo(
  fn: (repoDir: string) => Promise<void>
): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitakun-test-'));
  try {
    await execGit(['init', '-b', 'main'], dir);
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe('parseRemoteUrl & helpers', () => {
  it('parses GitHub HTTPS URL without user', () => {
    const info = parseRemoteUrl('https://github.com/DemTim/git-akun.git');
    assert.deepEqual(info, {
      kind: 'github-https',
      owner: 'DemTim',
      repo: 'git-akun',
      url: 'https://github.com/DemTim/git-akun.git',
      hasEmbeddedUser: false,
      cleanUrl: 'https://github.com/DemTim/git-akun.git',
    });
  });

  it('parses GitHub HTTPS URL with embedded user and strips it', () => {
    const info = parseRemoteUrl('https://userA@github.com/ownerA/project.git');
    assert.deepEqual(info, {
      kind: 'github-https',
      owner: 'ownerA',
      repo: 'project',
      url: 'https://userA@github.com/ownerA/project.git',
      hasEmbeddedUser: true,
      cleanUrl: 'https://github.com/ownerA/project.git',
    });
    assert.equal(
      stripHttpsUsername('https://token-or-user@github.com/o/r'),
      'https://github.com/o/r'
    );
  });

  it('parses GitHub SSH SCP and ssh:// URLs', () => {
    assert.deepEqual(parseRemoteUrl('git@github.com:owner/repo.git'), {
      kind: 'github-ssh',
      owner: 'owner',
      repo: 'repo',
      url: 'git@github.com:owner/repo.git',
      httpsUrl: 'https://github.com/owner/repo.git',
    });
    assert.deepEqual(parseRemoteUrl('ssh://git@github.com/owner/repo'), {
      kind: 'github-ssh',
      owner: 'owner',
      repo: 'repo',
      url: 'ssh://git@github.com/owner/repo',
      httpsUrl: 'https://github.com/owner/repo.git',
    });
  });

  it('marks non-GitHub remotes as unsupported and empty as none', () => {
    assert.deepEqual(parseRemoteUrl(null), { kind: 'none' });
    assert.deepEqual(parseRemoteUrl('   '), { kind: 'none' });
    assert.deepEqual(parseRemoteUrl('https://gitlab.com/owner/repo.git'), {
      kind: 'unsupported',
      url: 'https://gitlab.com/owner/repo.git',
    });
  });

  it('matches owner case-insensitively', () => {
    assert.equal(matchesOwner('AbrorilHuda', 'abrorilhuda'), true);
    assert.equal(matchesOwner('OwnerA', 'OwnerB'), false);
  });

  it('parses shortlog output', () => {
    const parsed = parseShortlog(
      '     3\tUser A <a@example.com>\n     1\tUser B <b@example.com>\n'
    );
    assert.deepEqual(parsed, [
      { commits: 3, name: 'User A', email: 'a@example.com' },
      { commits: 1, name: 'User B', email: 'b@example.com' },
    ]);
  });
});

describe('git & repo operations on temp repo', () => {
  it('handles repo with no commits and no remote', async () => {
    await withTempRepo(async (dir) => {
      const root = await getRepoRoot(dir);
      assert.ok(root);
      assert.equal(await getCommitCount(dir), 0);
      assert.deepEqual(await getAuthors(dir), []);
      assert.equal(await getLocalConfig(dir, 'user.name'), null);
      // Should ignore exit code 5
      await unsetLocalConfig(dir, 'gitakun.nonexistent');
    });
  });

  it('applies separate push and commit accounts, strips embedded user, keeps old backup, and resets cleanly', async () => {
    await withTempRepo(async (dir) => {
      await execGit(
        ['remote', 'add', 'origin', 'https://olduser@github.com/ownerA/repo.git'],
        dir
      );
      await setLocalConfig(
        dir,
        'remote.origin.pushurl',
        'https://oldpush@github.com/ownerA/repo.git'
      );
      await setLocalConfig(dir, 'user.name', 'Original Name');
      await setLocalConfig(dir, 'user.email', 'orig@example.com');

      const backup1 = await applyAccountToRepo(dir, accountA, accountB, null);
      assert.deepEqual(backup1, {
        userName: 'Original Name',
        userEmail: 'orig@example.com',
        credentialUsername: null,
        originUrl: 'https://olduser@github.com/ownerA/repo.git',
        originPushUrl: 'https://oldpush@github.com/ownerA/repo.git',
      });

      const cfg1 = await readRepoConfig(dir);
      assert.equal(cfg1.userName, accountB.name);
      assert.equal(cfg1.userEmail, accountB.email);
      assert.equal(cfg1.credentialUsername, accountA.username);
      assert.equal(cfg1.pushId, accountA.id);
      assert.equal(cfg1.commitId, accountB.id);
      assert.equal(cfg1.originUrl, 'https://github.com/ownerA/repo.git');
      assert.equal(cfg1.originPushUrl, 'https://github.com/ownerA/repo.git');

      // Different push & commit accounts chosen intentionally -> OK (no drift)
      assert.deepEqual(checkConfigDrift(cfg1, accountA, accountB), {
        kind: 'ok',
      });

      // Applying again preserves existing backup
      const backup2 = await applyAccountToRepo(
        dir,
        accountB,
        accountB,
        backup1
      );
      assert.deepEqual(backup2, backup1);

      // Drift detection when user.email changes manually
      await setLocalConfig(dir, 'user.email', 'drift@example.com');
      const driftedCfg = await readRepoConfig(dir);
      const drift = checkConfigDrift(driftedCfg, accountB, accountB);
      assert.equal(drift.kind, 'drift');

      // Unknown account after deletion
      assert.deepEqual(checkConfigDrift(driftedCfg, undefined, accountB), {
        kind: 'unknown-account',
        missingPush: true,
        missingCommit: false,
      });

      // Reset restores exact original values & unsets gitakun keys
      await resetRepo(dir, backup1);
      const restored = await readRepoConfig(dir);
      assert.equal(restored.userName, 'Original Name');
      assert.equal(restored.userEmail, 'orig@example.com');
      assert.equal(restored.credentialUsername, null);
      assert.equal(restored.pushId, null);
      assert.equal(restored.commitId, null);
      assert.equal(
        restored.originUrl,
        'https://olduser@github.com/ownerA/repo.git'
      );
      assert.equal(
        restored.originPushUrl,
        'https://oldpush@github.com/ownerA/repo.git'
      );
    });
  });

  it('keeps old commit author intact when switching commit account', async () => {
    await withTempRepo(async (dir) => {
      await applyAccountToRepo(dir, accountA, accountA, null);
      await fs.writeFile(path.join(dir, 'a.txt'), 'a');
      await execGit(['add', 'a.txt'], dir);
      await execGit(['commit', '-m', 'commit A'], dir);

      await applyAccountToRepo(dir, accountA, accountB, null);
      await fs.writeFile(path.join(dir, 'b.txt'), 'b');
      await execGit(['add', 'b.txt'], dir);
      await execGit(['commit', '-m', 'commit B'], dir);

      const log = await execGit(['log', '--format=%s|%an|%ae'], dir);
      assert.equal(
        log.stdout.trim(),
        'commit B|User B|b@example.com\ncommit A|User A|a@example.com'
      );

      const authors = await getAuthors(dir);
      assert.equal(authors.length, 2);
      assert.equal(authors[0].commits, 1);
      assert.equal(authors[1].commits, 1);
    });
  });

  it('supports commit-only apply when GCM is unavailable (pushAccount = null)', async () => {
    await withTempRepo(async (dir) => {
      await execGit(
        ['remote', 'add', 'origin', 'https://olduser@github.com/o/r.git'],
        dir
      );
      await setRemoteUrl(dir, 'https://olduser@github.com/o/r.git', 'origin');
      await applyAccountToRepo(dir, null, accountB, null);
      const cfg = await readRepoConfig(dir);
      assert.equal(cfg.userName, accountB.name);
      assert.equal(cfg.userEmail, accountB.email);
      assert.equal(cfg.commitId, accountB.id);
      assert.equal(cfg.credentialUsername, null);
      assert.equal(cfg.pushId, null);
      assert.equal(cfg.originUrl, 'https://olduser@github.com/o/r.git');
    });
  });
});
