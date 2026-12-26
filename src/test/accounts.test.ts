import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  AccountStore,
  KeyValueStore,
  validateEmail,
  validateUsername,
} from '../accounts';

function createMemoryStore(): KeyValueStore {
  const data = new Map<string, unknown>();
  return {
    get<T>(key: string): T | undefined {
      return data.get(key) as T | undefined;
    },
    async update(key: string, value: unknown): Promise<void> {
      data.set(key, value);
    },
  };
}

describe('accounts validation', () => {
  it('validates GitHub usernames', () => {
    assert.equal(validateUsername('AbrorilHuda', []), null);
    assert.equal(validateUsername('user-123', []), null);
    assert.equal(validateUsername('a', []), null);
    assert.ok(validateUsername('', []));
    assert.ok(validateUsername('-bad', []));
    assert.ok(validateUsername('bad-', []));
    assert.ok(validateUsername('bad--name', []));
    assert.ok(validateUsername('bad user', []));
    assert.ok(validateUsername('a'.repeat(40), []));
  });

  it('validates emails', () => {
    assert.equal(validateEmail('user@example.com'), null);
    assert.ok(validateEmail(''));
    assert.ok(validateEmail('invalid'));
    assert.ok(validateEmail('a@b'));
  });
});

describe('AccountStore CRUD (F1-F3)', () => {
  it('adds, lists, updates, and removes accounts with uniqueness enforcement', async () => {
    const store = new AccountStore(createMemoryStore());
    assert.deepEqual(store.list(), []);

    const accA = await store.add({
      label: ' Pribadi ',
      username: 'UserA',
      name: 'User A',
      email: 'a@example.com',
    });
    assert.equal(accA.label, 'Pribadi');
    assert.equal(store.getById(accA.id)?.username, 'UserA');
    assert.equal(store.findByUsername('usera')?.id, accA.id);

    // Duplicate label (case-insensitive) rejected
    await assert.rejects(() =>
      store.add({
        label: 'pribadi',
        username: 'UserB',
        name: 'User B',
        email: 'b@example.com',
      })
    );

    // Duplicate username (case-insensitive) rejected
    await assert.rejects(() =>
      store.add({
        label: 'Kerja',
        username: 'usera',
        name: 'User B',
        email: 'b@example.com',
      })
    );

    const accB = await store.add({
      label: 'Kerja',
      username: 'UserB',
      name: 'User B',
      email: 'b@example.com',
    });
    assert.equal(store.list().length, 2);

    // Update keeping own label/username succeeds
    const updatedA = await store.update(accA.id, {
      label: 'Pribadi',
      username: 'UserA',
      name: 'User A Updated',
      email: 'a-new@example.com',
    });
    assert.equal(updatedA.name, 'User A Updated');
    assert.equal(store.getById(accA.id)?.email, 'a-new@example.com');

    // Update colliding with accB fails
    await assert.rejects(() =>
      store.update(accA.id, {
        label: 'Kerja',
        username: 'UserA',
        name: 'User A',
        email: 'a@example.com',
      })
    );

    // Remove
    assert.equal(await store.remove(accB.id), true);
    assert.equal(await store.remove('non-existent'), false);
    assert.equal(store.list().length, 1);
  });
});
