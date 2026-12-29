import * as path from 'path';
import * as vscode from 'vscode';
import { applyLogin, credentialsPath, globalConfigPath, LoginSnapshot, readCurrentLogin, toMs } from './claudeFiles';
import { accountId, fingerprint, ProfileStore } from './profileStore';
import { AccountStatusBar, chooseSaved, pickAccount } from './ui';

const HELP_TEXT =
  '1. In Claude Code, run /login and sign in with the other account.\n' +
  '2. Click the Claude account in the status bar and choose "Save current login".\n\n' +
  'Save your current account first so its login is kept.';

export function activate(ctx: vscode.ExtensionContext): void {
  const store = new ProfileStore(ctx);
  const statusBar = new AccountStatusBar();
  ctx.subscriptions.push(statusBar);

  // Run file/secret operations one at a time so a sync never interleaves with a switch.
  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  }

  let current: LoginSnapshot | undefined;

  /** Reads the live login, keeps its saved copy up to date (tokens rotate), refreshes the status bar. */
  async function refresh(): Promise<void> {
    try {
      current = await readCurrentLogin();
    } catch (err) {
      current = undefined;
      statusBar.showError(errorMessage(err));
      return;
    }
    if (!current) {
      statusBar.update(undefined, undefined);
      return;
    }
    const id = accountId(current.oauthAccount);
    const meta = store.get(id);
    if (meta && meta.fingerprint !== fingerprint(current)) {
      await store.save(current);
    }
    statusBar.update(current, store.get(id));
  }
  const sync = () => serial(refresh);

  let timer: NodeJS.Timeout | undefined;
  const scheduleSync = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void sync().catch(() => undefined), 700);
  };

  for (const file of [credentialsPath(), globalConfigPath()]) {
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)),
    );
    watcher.onDidChange(scheduleSync);
    watcher.onDidCreate(scheduleSync);
    watcher.onDidDelete(scheduleSync);
    ctx.subscriptions.push(watcher);
  }
  // Fallback in case file watching outside the workspace misses an event.
  const poll = setInterval(scheduleSync, 30_000);
  ctx.subscriptions.push(
    { dispose: () => (clearInterval(poll), clearTimeout(timer)) },
    vscode.window.onDidChangeWindowState((s) => s.focused && scheduleSync()),
  );

  async function saveCurrent(): Promise<void> {
    await serial(async () => {
      const snap = await readCurrentLogin();
      if (!snap) {
        vscode.window.showWarningMessage('No Claude login found. Run /login in Claude Code first.');
        return;
      }
      const email = snap.oauthAccount.emailAddress;
      const existing = store.get(accountId(snap.oauthAccount));
      let label = existing?.label;
      if (!existing) {
        label = await vscode.window.showInputBox({
          title: 'Save Claude account',
          prompt: `Name for ${email}`,
          value: email,
        });
        if (label === undefined) {
          return;
        }
      }
      const meta = await store.save(snap, label?.trim() || email);
      vscode.window.showInformationMessage(`Saved Claude account "${meta.label}".`);
    });
    await sync();
  }

  async function switchTo(id: string): Promise<void> {
    const meta = store.get(id);
    if (!meta) {
      return;
    }
    const switched = await serial(async () => {
      const target = await store.load(id);
      if (!target) {
        vscode.window.showErrorMessage(
          `The saved login for "${meta.label}" is missing. Log in with it again and save it.`,
        );
        return false;
      }
      const expiry = toMs(target.claudeAiOauth.refreshTokenExpiresAt);
      if (expiry !== undefined && expiry < Date.now()) {
        const go = await vscode.window.showWarningMessage(
          `The saved login for "${meta.label}" has probably expired. You may need to run /login again after switching.`,
          { modal: true },
          'Switch Anyway',
        );
        if (!go) {
          return false;
        }
      }

      const live = await readCurrentLogin();
      if (live) {
        const liveId = accountId(live.oauthAccount);
        if (liveId === id) {
          vscode.window.showInformationMessage(`Already using "${meta.label}".`);
          return false;
        }
        if (store.get(liveId)) {
          // Capture the latest (possibly refreshed) tokens before leaving this account.
          await store.save(live);
        } else {
          const choice = await vscode.window.showWarningMessage(
            `You're logged in as ${live.oauthAccount.emailAddress}, which isn't saved. Switching will replace that login.`,
            { modal: true },
            'Save and Switch',
            'Switch Without Saving',
          );
          if (!choice) {
            return false;
          }
          if (choice === 'Save and Switch') {
            await store.save(live, live.oauthAccount.emailAddress);
          }
        }
      }

      await applyLogin(target);
      return true;
    });
    await sync();

    if (switched) {
      const reload = await vscode.window.showInformationMessage(
        `Switched Claude account to "${meta.label}". Reload the window so Claude Code uses it ` +
          '(restart any `claude` running in terminals too).',
        'Reload Window',
      );
      if (reload) {
        await vscode.commands.executeCommand('workbench.action.reloadWindow');
      }
    }
  }

  async function rename(id: string): Promise<void> {
    const meta = store.get(id);
    if (!meta) {
      return;
    }
    const label = await vscode.window.showInputBox({ title: 'Rename Claude account', value: meta.label });
    if (label?.trim()) {
      await store.rename(id, label.trim());
      await sync();
    }
  }

  async function remove(id: string): Promise<void> {
    const meta = store.get(id);
    if (!meta) {
      return;
    }
    const ok = await vscode.window.showWarningMessage(
      `Remove saved account "${meta.label}"? Its saved login will be deleted from this extension. ` +
        'If it is the active account, Claude Code stays logged in.',
      { modal: true },
      'Remove',
    );
    if (ok) {
      await serial(() => store.remove(id));
      await sync();
    }
  }

  async function showPicker(): Promise<void> {
    await sync();
    const action = await pickAccount(store.list(), current);
    switch (action?.kind) {
      case 'switch':
        return switchTo(action.id);
      case 'rename':
        return rename(action.id);
      case 'remove':
        return remove(action.id);
      case 'save':
        return saveCurrent();
      case 'help':
        await vscode.window.showInformationMessage('Add another Claude account', { modal: true, detail: HELP_TEXT });
        return;
    }
  }

  const register = (command: string, fn: () => Promise<void>) =>
    ctx.subscriptions.push(
      vscode.commands.registerCommand(command, () =>
        fn().catch((err) => vscode.window.showErrorMessage(`Claude Accounts: ${errorMessage(err)}`)),
      ),
    );

  register('claudeAccounts.switch', showPicker);
  register('claudeAccounts.saveCurrent', saveCurrent);
  register('claudeAccounts.rename', async () => {
    const meta = await chooseSaved(store.list(), 'Account to rename');
    if (meta) {
      await rename(meta.id);
    }
  });
  register('claudeAccounts.remove', async () => {
    const meta = await chooseSaved(store.list(), 'Account to remove');
    if (meta) {
      await remove(meta.id);
    }
  });

  void sync().catch(() => undefined);
}

export function deactivate(): void {}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
