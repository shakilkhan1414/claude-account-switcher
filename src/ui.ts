import * as vscode from 'vscode';
import { LoginSnapshot } from './claudeFiles';
import { accountId, AccountMeta } from './profileStore';

export class AccountStatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(
    'claudeAccounts.status',
    vscode.StatusBarAlignment.Right,
    100,
  );

  constructor() {
    this.item.name = 'Claude Account';
    this.item.command = 'claudeAccounts.switch';
    this.item.text = '$(account) Claude';
    this.item.show();
  }

  update(current: LoginSnapshot | undefined, meta: AccountMeta | undefined): void {
    const md = new vscode.MarkdownString(undefined, true);
    if (!current) {
      this.item.text = '$(account) Claude: logged out';
      md.appendMarkdown('**No Claude login found.**\n\nClick to switch to a saved account.');
      this.item.tooltip = md;
      return;
    }
    const acc = current.oauthAccount;
    this.item.text = meta ? `$(account) ${meta.label}` : `$(account) ${acc.emailAddress} $(warning)`;
    md.appendMarkdown('**Claude account**\n\n');
    md.appendText(acc.emailAddress);
    if (acc.organizationName) {
      md.appendMarkdown('\n\nOrg: ');
      md.appendText(acc.organizationName);
    }
    if (current.claudeAiOauth.subscriptionType) {
      md.appendMarkdown('\n\nPlan: ');
      md.appendText(current.claudeAiOauth.subscriptionType);
    }
    md.appendMarkdown(
      meta ? '\n\n---\n\nClick to switch account' : '\n\n---\n\n$(warning) Not saved yet. Click to save it.',
    );
    this.item.tooltip = md;
  }

  showError(message: string): void {
    this.item.text = '$(account) Claude $(error)';
    this.item.tooltip = message;
  }

  dispose(): void {
    this.item.dispose();
  }
}

export type PickAction =
  | { kind: 'switch' | 'rename' | 'remove'; id: string }
  | { kind: 'save' }
  | { kind: 'help' };

interface Item extends vscode.QuickPickItem {
  action?: PickAction;
}

const renameButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('edit'), tooltip: 'Rename' };
const removeButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('trash'), tooltip: 'Remove' };

export function pickAccount(
  accounts: AccountMeta[],
  current: LoginSnapshot | undefined,
): Promise<PickAction | undefined> {
  const currentId = current ? accountId(current.oauthAccount) : undefined;
  const items: Item[] = [];

  if (accounts.length) {
    items.push({ label: 'Saved accounts', kind: vscode.QuickPickItemKind.Separator });
  }
  for (const a of accounts) {
    const active = a.id === currentId;
    const expired = a.refreshTokenExpiresAt !== undefined && a.refreshTokenExpiresAt < Date.now();
    items.push({
      label: `${active ? '$(pass-filled)' : '$(account)'} ${a.label}`,
      description: [
        a.label !== a.email ? a.email : undefined,
        a.plan,
        active ? 'active' : undefined,
        expired ? '$(warning) login expired' : undefined,
      ]
        .filter(Boolean)
        .join(' · '),
      detail: a.orgName,
      buttons: [renameButton, removeButton],
      action: { kind: 'switch', id: a.id },
    });
  }

  items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
  if (current && !accounts.some((a) => a.id === currentId)) {
    items.push({
      label: '$(add) Save current login',
      description: current.oauthAccount.emailAddress,
      action: { kind: 'save' },
    });
  }
  items.push({ label: '$(question) How to add another account', action: { kind: 'help' } });

  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<Item>();
    qp.title = 'Claude Accounts';
    qp.placeholder = accounts.length ? 'Select an account to switch to' : 'No saved accounts yet';
    qp.matchOnDescription = true;
    qp.items = items;

    let result: PickAction | undefined;
    qp.onDidAccept(() => {
      result = qp.selectedItems[0]?.action;
      qp.hide();
    });
    qp.onDidTriggerItemButton((e) => {
      const action = e.item.action;
      if (action?.kind === 'switch') {
        result = { kind: e.button === renameButton ? 'rename' : 'remove', id: action.id };
        qp.hide();
      }
    });
    qp.onDidHide(() => {
      qp.dispose();
      resolve(result);
    });
    qp.show();
  });
}

/** Lets the user choose a saved account (for the rename/remove palette commands). */
export async function chooseSaved(accounts: AccountMeta[], placeHolder: string): Promise<AccountMeta | undefined> {
  if (!accounts.length) {
    vscode.window.showInformationMessage('No saved Claude accounts yet.');
    return undefined;
  }
  const pick = await vscode.window.showQuickPick(
    accounts.map((a) => ({ label: a.label, description: a.email, meta: a })),
    { placeHolder },
  );
  return pick?.meta;
}
