// Reads and writes Claude Code's login files. Has no dependency on the vscode API
// so it can be tested with plain Node.
//
// Claude Code (Windows/Linux) keeps the login in two files:
//   <configDir>/.credentials.json  -> claudeAiOauth (tokens), organizationUuid, mcpOAuth (MCP connector logins)
//   ~/.claude.json                 -> oauthAccount (identity) plus lots of unrelated config
// Only the account-specific keys are swapped; everything else is preserved.

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

export interface OAuthAccount {
  accountUuid: string;
  emailAddress: string;
  organizationUuid?: string;
  organizationName?: string;
  displayName?: string;
  [key: string]: unknown;
}

export interface ClaudeAiOauth {
  accessToken: string;
  refreshToken: string;
  expiresAt?: number;
  refreshTokenExpiresAt?: number;
  subscriptionType?: string;
  [key: string]: unknown;
}

export interface LoginSnapshot {
  claudeAiOauth: ClaudeAiOauth;
  /** Top-level organizationUuid in .credentials.json (may be absent). */
  organizationUuid?: string;
  oauthAccount: OAuthAccount;
}

export function configDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

export function credentialsPath(): string {
  return path.join(configDir(), '.credentials.json');
}

export function globalConfigPath(): string {
  return process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
    : path.join(os.homedir(), '.claude.json');
}

const BACKUP_SUFFIX = '.account-switcher.bak';

/** Accepts seconds or milliseconds since epoch and returns milliseconds. */
export function toMs(t: unknown): number | undefined {
  if (typeof t !== 'number' || !isFinite(t) || t <= 0) {
    return undefined;
  }
  return t < 1e12 ? t * 1000 : t;
}

async function readJson(file: string): Promise<Record<string, any> | undefined> {
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return undefined;
    }
    throw err;
  }
  if (raw.charCodeAt(0) === 0xfeff) {
    raw = raw.slice(1);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${file} is not valid JSON`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Write to a temp file, then rename over the target. Retries the rename because
 *  Windows refuses it while another process (Claude Code) has the file open. */
async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (err: any) {
      if (attempt >= 9 || !['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) {
        await fs.rm(tmp, { force: true });
        throw err;
      }
      await sleep(100);
    }
  }
}

/** Returns the currently logged-in account, or undefined if Claude Code is logged out. */
export async function readCurrentLogin(): Promise<LoginSnapshot | undefined> {
  const creds = await readJson(credentialsPath());
  const cfg = await readJson(globalConfigPath());
  const oauth = creds?.claudeAiOauth;
  const account = cfg?.oauthAccount;
  if (!oauth?.refreshToken || !account?.accountUuid) {
    return undefined;
  }
  return {
    claudeAiOauth: oauth,
    organizationUuid: creds?.organizationUuid,
    oauthAccount: account,
  };
}

/** Makes `snap` the active Claude Code login. Backs up both files first. */
export async function applyLogin(snap: LoginSnapshot): Promise<void> {
  const credsFile = credentialsPath();
  const cfgFile = globalConfigPath();

  const cfg = await readJson(cfgFile);
  if (!cfg) {
    throw new Error(`${cfgFile} not found. Start Claude Code and log in once before switching.`);
  }
  const creds = (await readJson(credsFile)) ?? {};

  await fs.mkdir(path.dirname(credsFile), { recursive: true });
  await fs.copyFile(cfgFile, cfgFile + BACKUP_SUFFIX);
  const hadCreds = await fs.copyFile(credsFile, credsFile + BACKUP_SUFFIX).then(
    () => true,
    () => false,
  );

  creds.claudeAiOauth = snap.claudeAiOauth;
  if (snap.organizationUuid !== undefined) {
    creds.organizationUuid = snap.organizationUuid;
  } else {
    delete creds.organizationUuid;
  }
  await writeJsonAtomic(credsFile, creds);

  try {
    cfg.oauthAccount = snap.oauthAccount;
    await writeJsonAtomic(cfgFile, cfg);
  } catch (err) {
    // Keep the two files consistent: roll the credentials back.
    if (hadCreds) {
      await fs.copyFile(credsFile + BACKUP_SUFFIX, credsFile).catch(() => undefined);
    }
    throw err;
  }
}
