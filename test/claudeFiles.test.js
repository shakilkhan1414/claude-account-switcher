// Round-trip test for the file swapping logic, run against a fake config dir.
// Never touches your real ~/.claude files.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-switcher-test-'));
process.env.CLAUDE_CONFIG_DIR = dir;
const files = require('../out/claudeFiles');

const credsFile = path.join(dir, '.credentials.json');
const cfgFile = path.join(dir, '.claude.json');

const accountA = {
  claudeAiOauth: { accessToken: 'a-access', refreshToken: 'a-refresh', expiresAt: 1, subscriptionType: 'max' },
  organizationUuid: 'org-a',
  oauthAccount: { accountUuid: 'uuid-a', emailAddress: 'a@example.com', organizationUuid: 'org-a' },
};
const accountB = {
  claudeAiOauth: { accessToken: 'b-access', refreshToken: 'b-refresh', expiresAt: 2, subscriptionType: 'pro' },
  oauthAccount: { accountUuid: 'uuid-b', emailAddress: 'b@example.com', organizationUuid: 'org-b' },
};

(async () => {
  try {
    assert.strictEqual(await files.readCurrentLogin(), undefined, 'logged out when files missing');

    fs.writeFileSync(
      credsFile,
      JSON.stringify({ mcpOAuth: { srv: { token: 'keep-me' } }, ...accountA, oauthAccount: undefined }),
    );
    // Leading BOM, like some Windows editors write.
    fs.writeFileSync(
      cfgFile,
      '﻿' + JSON.stringify({ projects: { x: 1 }, mcpServers: { y: 2 }, oauthAccount: accountA.oauthAccount }),
    );

    const live = await files.readCurrentLogin();
    assert.strictEqual(live.oauthAccount.emailAddress, 'a@example.com');
    assert.strictEqual(live.claudeAiOauth.refreshToken, 'a-refresh');
    assert.strictEqual(live.organizationUuid, 'org-a');

    await files.applyLogin(accountB);
    const creds = JSON.parse(fs.readFileSync(credsFile, 'utf8'));
    const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    assert.deepStrictEqual(creds.claudeAiOauth, accountB.claudeAiOauth, 'tokens swapped');
    assert.strictEqual(creds.organizationUuid, undefined, 'stale organizationUuid removed');
    assert.deepStrictEqual(creds.mcpOAuth, { srv: { token: 'keep-me' } }, 'MCP logins preserved');
    assert.deepStrictEqual(cfg.oauthAccount, accountB.oauthAccount, 'identity swapped');
    assert.deepStrictEqual(cfg.projects, { x: 1 }, 'other config preserved');
    assert.deepStrictEqual(cfg.mcpServers, { y: 2 }, 'other config preserved');
    assert.ok(fs.existsSync(credsFile + '.account-switcher.bak'), 'credentials backed up');
    assert.ok(fs.existsSync(cfgFile + '.account-switcher.bak'), 'config backed up');
    assert.deepStrictEqual(
      fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
      [],
      'no temp files left behind',
    );

    await files.applyLogin(accountA);
    const back = await files.readCurrentLogin();
    assert.strictEqual(back.oauthAccount.emailAddress, 'a@example.com');
    assert.strictEqual(back.organizationUuid, 'org-a');

    assert.strictEqual(files.toMs(1_700_000_000), 1_700_000_000_000, 'seconds -> ms');
    assert.strictEqual(files.toMs(1_700_000_000_000), 1_700_000_000_000, 'ms unchanged');
    assert.strictEqual(files.toMs(undefined), undefined);

    console.log('All claudeFiles tests passed.');
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
