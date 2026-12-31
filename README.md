<div align="center">

<img src=".github/assets/banner.svg" width="100%" alt="Account Switcher for Claude Code: a VS Code extension"/>

<br/>

<img src="https://img.shields.io/badge/VS%20Code-1.90%2B-007ACC?style=flat-square" alt="VS Code 1.90 or newer"/>
<img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5"/>
<img src="https://img.shields.io/badge/Tokens-SecretStorage-3ddc84?style=flat-square" alt="Tokens kept in SecretStorage"/>
<img src="https://img.shields.io/badge/Runtime%20dependencies-0-8b5cf6?style=flat-square" alt="No runtime dependencies"/>

</div>

**Account Switcher for Claude Code** is a VS Code extension that saves several Claude Code logins, for example work and personal, and switches between them from the status bar. No more logging out and back in.

> An unofficial, personal project. It is not made or endorsed by Anthropic. It works with the login files Claude Code uses on **Windows and Linux**.

## ✨ Features

- 👤 **Status bar item** that shows the active Claude account; click it to switch
- 💾 **Save, rename and remove** accounts from one list
- 🔐 **Tokens stay encrypted** in VS Code SecretStorage, protected by the operating system
- 🔄 **Stays up to date:** when Claude Code refreshes its tokens, the saved copy is updated too
- 🧯 **Careful with your files:** both login files are backed up before each switch, written atomically, and rolled back if the second write fails
- ⚠️ **Warns you** before replacing a login you haven't saved, or using one that has probably expired

## 🖱️ How to use it

1. The status bar (bottom right) shows the active Claude account. Click it to switch.
2. **Add an account:** run `/login` in Claude Code with that account, then click the status bar item → **Save current login**.
3. Use the ✏️ / 🗑️ buttons in the list to rename or remove a saved account.
4. After switching, reload the window. Restart any `claude` running in a terminal.

## 🏗️ How it works

```mermaid
flowchart LR
  SB[Status bar + picker] --> EX[extension.ts<br/>one operation at a time]
  EX --> PS[(SecretStorage<br/>saved logins)]
  EX --> CF[claudeFiles.ts<br/>backup · atomic write · rollback]
  CF --> C1["~/.claude/.credentials.json"]
  CF --> C2["~/.claude.json"]
  C1 -. file watcher .-> EX
  C2 -. file watcher .-> EX
```

Switching rewrites `claudeAiOauth` and `organizationUuid` in `~/.claude/.credentials.json`, and `oauthAccount` in `~/.claude.json`. Everything else in those files (MCP logins, projects, settings) is kept. Before each switch both files are copied to `*.account-switcher.bak`.

> The `.bak` files contain login tokens, just like the originals. Don't share or commit them.

## 🚀 Build and install

```bash
git clone https://github.com/shakilkhan1414/claude-account-switcher.git
cd claude-account-switcher
npm install
npm test             # file-swap tests against a temp folder
npm run package      # creates claude-account-switcher-0.1.0.vsix
code --install-extension claude-account-switcher-0.1.0.vsix
```

## 📁 Project structure

```
src/
├── extension.ts      # commands, file watching and the switch flow
├── claudeFiles.ts    # reads and writes Claude Code's login files (no VS Code API)
├── profileStore.ts   # saved accounts in SecretStorage
└── ui.ts             # status bar item and account picker
test/                 # file-swap tests, plain Node
```

<div align="center">
<br/>

Built by **[MD Shakil Khan](https://github.com/shakilkhan1414)** · [Portfolio](https://shakildev.com) · [LinkedIn](https://www.linkedin.com/in/shakilkhan19/)

</div>
