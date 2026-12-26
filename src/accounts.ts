import { randomUUID } from 'node:crypto';
import type { Account } from './repo';

export const ACCOUNTS_STORAGE_KEY = 'gitAkun.accounts';

export interface KeyValueStore {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface AccountInput {
  label: string;
  username: string;
  name: string;
  email: string;
}

export type ValidationResult = string | null;

// GitHub username rules: 1-39 chars, alphanumeric or single hyphens,
// cannot start or end with a hyphen.
const GITHUB_USERNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateLabel(
  raw: string,
  existing: readonly Account[],
  excludeId?: string
): ValidationResult {
  const value = raw.trim();
  if (!value) {
    return 'Label wajib diisi.';
  }
  const duplicate = existing.some(
    (acc) =>
      acc.id !== excludeId && acc.label.toLowerCase() === value.toLowerCase()
  );
  if (duplicate) {
    return `Label "${value}" sudah digunakan.`;
  }
  return null;
}

export function validateUsername(
  raw: string,
  existing: readonly Account[],
  excludeId?: string
): ValidationResult {
  const value = raw.trim();
  if (!value) {
    return 'Username GitHub wajib diisi.';
  }
  if (!GITHUB_USERNAME_RE.test(value)) {
    return 'Format username GitHub tidak valid (huruf/angka/strip, maks 39 karakter, tidak diawali/diakhiri strip atau "--").';
  }
  const duplicate = existing.some(
    (acc) =>
      acc.id !== excludeId && acc.username.toLowerCase() === value.toLowerCase()
  );
  if (duplicate) {
    return `Username "${value}" sudah terdaftar.`;
  }
  return null;
}

export function validateCommitName(raw: string): ValidationResult {
  if (!raw.trim()) {
    return 'Nama commit wajib diisi.';
  }
  return null;
}

export function validateEmail(raw: string): ValidationResult {
  const value = raw.trim();
  if (!value) {
    return 'Email commit wajib diisi.';
  }
  if (!EMAIL_RE.test(value)) {
    return 'Format email tidak valid.';
  }
  return null;
}

export function validateAccountInput(
  input: AccountInput,
  existing: readonly Account[],
  excludeId?: string
): ValidationResult {
  return (
    validateLabel(input.label, existing, excludeId) ??
    validateUsername(input.username, existing, excludeId) ??
    validateCommitName(input.name) ??
    validateEmail(input.email)
  );
}

export class AccountStore {
  constructor(private readonly store: KeyValueStore) {}

  list(): Account[] {
    const raw = this.store.get<Account[]>(ACCOUNTS_STORAGE_KEY);
    return Array.isArray(raw) ? [...raw] : [];
  }

  getById(id: string): Account | undefined {
    return this.list().find((acc) => acc.id === id);
  }

  findByUsername(username: string): Account | undefined {
    const target = username.toLowerCase();
    return this.list().find((acc) => acc.username.toLowerCase() === target);
  }

  async add(input: AccountInput): Promise<Account> {
    const accounts = this.list();
    const error = validateAccountInput(input, accounts);
    if (error) {
      throw new Error(error);
    }
    const account: Account = {
      id: randomUUID(),
      label: input.label.trim(),
      username: input.username.trim(),
      name: input.name.trim(),
      email: input.email.trim(),
    };
    accounts.push(account);
    await this.store.update(ACCOUNTS_STORAGE_KEY, accounts);
    return account;
  }

  async update(id: string, input: AccountInput): Promise<Account> {
    const accounts = this.list();
    const index = accounts.findIndex((acc) => acc.id === id);
    if (index === -1) {
      throw new Error('Akun tidak ditemukan.');
    }
    const error = validateAccountInput(input, accounts, id);
    if (error) {
      throw new Error(error);
    }
    const updated: Account = {
      id,
      label: input.label.trim(),
      username: input.username.trim(),
      name: input.name.trim(),
      email: input.email.trim(),
    };
    accounts[index] = updated;
    await this.store.update(ACCOUNTS_STORAGE_KEY, accounts);
    return updated;
  }

  async remove(id: string): Promise<boolean> {
    const accounts = this.list();
    const next = accounts.filter((acc) => acc.id !== id);
    if (next.length === accounts.length) {
      return false;
    }
    await this.store.update(ACCOUNTS_STORAGE_KEY, next);
    return true;
  }
}
