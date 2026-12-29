# Account Switcher for Claude Code

Save several Claude Code logins and switch between them from the VS Code status bar.

## Use

- The status bar (bottom right) shows the active Claude account. Click it to switch.
- **Add an account:** run `/login` in Claude Code with that account, then click the status bar item → **Save current login**.
- Use the ✏️ / 🗑️ buttons in the list to rename or remove a saved account.
- After switching, reload the window. Restart any `claude` running in a terminal.

## How it works

Switching rewrites `claudeAiOauth` and `organizationUuid` in `~/.claude/.credentials.json`,
and `oauthAccount` in `~/.claude.json`. Everything else in those files (MCP logins, projects, settings) is kept.
Before each switch both files are copied to `*.account-switcher.bak`.

Saved logins are kept in VS Code SecretStorage (encrypted by the OS). The extension watches the credential
file and updates the saved copy whenever Claude Code refreshes its tokens.

## Build

```
npm install
npm test          # file-swap tests against a temp folder
npm run package   # creates claude-account-switcher-0.1.0.vsix
code --install-extension claude-account-switcher-0.1.0.vsix
```
