// Saved accounts. The list (labels, emails) lives in globalState; the tokens live
// in VS Code SecretStorage, which is encrypted by the OS.

import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { LoginSnapshot, OAuthAccount, toMs } from './claudeFiles';

export interface AccountMeta {
  id: string;
  label: string;
  email: string;
  orgName?: string;
  plan?: string;
  savedAt: number;
  refreshTokenExpiresAt?: number;
  /** Hash of the saved tokens, used to detect token refreshes without reading secrets. */
  fingerprint: string;
}

const INDEX_KEY = 'claudeAccounts.index';
const secretKey = (id: string) => `claudeAccounts.login.${id}`;

export function accountId(account: OAuthAccount): string {
  return `${account.accountUuid}:${account.organizationUuid ?? ''}`;
}

export function fingerprint(snap: LoginSnapshot): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([snap.claudeAiOauth, snap.organizationUuid ?? null]))
    .digest('hex');
}

export class ProfileStore {
  constructor(private readonly ctx: vscode.ExtensionContext) {}

  list(): AccountMeta[] {
    return this.ctx.globalState.get<AccountMeta[]>(INDEX_KEY, []);
  }

  get(id: string): AccountMeta | undefined {
    return this.list().find((a) => a.id === id);
  }

  /** Saves or updates an account. Keeps the existing label unless a new one is given. */
  async save(snap: LoginSnapshot, label?: string): Promise<AccountMeta> {
    const id = accountId(snap.oauthAccount);
    const existing = this.get(id);
    const meta: AccountMeta = {
      id,
      label: label ?? existing?.label ?? snap.oauthAccount.emailAddress,
      email: snap.oauthAccount.emailAddress,
      orgName: snap.oauthAccount.organizationName,
      plan: snap.claudeAiOauth.subscriptionType,
      savedAt: Date.now(),
      refreshTokenExpiresAt: toMs(snap.claudeAiOauth.refreshTokenExpiresAt),
      fingerprint: fingerprint(snap),
    };
    await this.ctx.secrets.store(secretKey(id), JSON.stringify(snap));
    await this.writeIndex([...this.list().filter((a) => a.id !== id), meta]);
    return meta;
  }

  async load(id: string): Promise<LoginSnapshot | undefined> {
    const raw = await this.ctx.secrets.get(secretKey(id));
    return raw ? (JSON.parse(raw) as LoginSnapshot) : undefined;
  }

  async rename(id: string, label: string): Promise<void> {
    await this.writeIndex(this.list().map((a) => (a.id === id ? { ...a, label } : a)));
  }

  async remove(id: string): Promise<void> {
    await this.ctx.secrets.delete(secretKey(id));
    await this.writeIndex(this.list().filter((a) => a.id !== id));
  }

  private async writeIndex(list: AccountMeta[]): Promise<void> {
    list.sort((a, b) => a.label.localeCompare(b.label));
    await this.ctx.globalState.update(INDEX_KEY, list);
  }
}
