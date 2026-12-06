import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT, CACHE_STATS_PATH } from "./helpers.mjs";

const INSTALL_SH = path.join(REPO_ROOT, "integrations", "pi", "install.sh");

function resolveBash() {
  const probe = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" });
  const candidate = probe.stdout?.trim();
  if (probe.status === 0 && candidate && fs.existsSync(candidate)) {
    return candidate;
  }
  for (const fallback of ["/bin/bash", "/usr/bin/bash", "/usr/sbin/bash"]) {
    if (fs.existsSync(fallback)) return fallback;
  }
  throw new Error("cannot locate bash binary for install.sh tests");
}

const BASH = resolveBash();
const SOURCE_BYTES = fs.readFileSync(CACHE_STATS_PATH);

function runInstall(envOverrides, { dropHome = false } = {}) {
  const env = { ...process.env };
  delete env.PI_EXT_DEST;
  if (dropHome) delete env.HOME;
  Object.assign(env, envOverrides);
  return spawnSync(BASH, [INSTALL_SH], { encoding: "utf8", env });
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cache-stats-install-"));

try {
  // 1. First install via HOME -> outputs "changed:", creates file matching source
  const fakeHome = path.join(tmpRoot, "home");
  fs.mkdirSync(fakeHome, { recursive: true });
  const expectedHomeDest = path.join(fakeHome, ".pi", "agent", "extensions", "cache-stats.ts");

  const first = runInstall({ HOME: fakeHome });
  assert.equal(first.status, 0, `first install failed: ${first.stderr}`);
  assert.match(first.stdout, /\bchanged:/);
  assert.ok(fs.existsSync(expectedHomeDest), "installed file must exist");
  assert.deepEqual(fs.readFileSync(expectedHomeDest), SOURCE_BYTES);
  assert.equal(fs.statSync(expectedHomeDest).mode & 0o777, 0o644);

  // 2. Second install -> outputs "unchanged:" and preserves mtimeMs
  const backdatedSec = Math.floor(Date.now() / 1000) - 60;
  fs.utimesSync(expectedHomeDest, backdatedSec, backdatedSec);
  const mtimeBefore = fs.statSync(expectedHomeDest).mtimeMs;

  const second = runInstall({ HOME: fakeHome });
  assert.equal(second.status, 0, `second install failed: ${second.stderr}`);
  assert.match(second.stdout, /\bunchanged:/);
  assert.equal(fs.statSync(expectedHomeDest).mtimeMs, mtimeBefore, "unchanged install must not rewrite or touch mtime");

  // 3. Explicit PI_EXT_DEST succeeds even without HOME (env -u HOME PI_EXT_DEST=...)
  const customDest = path.join(tmpRoot, "custom", "nested", "cache-stats.ts");
  const withoutHome = runInstall({ PI_EXT_DEST: customDest }, { dropHome: true });
  assert.equal(withoutHome.status, 0, `PI_EXT_DEST without HOME failed: ${withoutHome.stderr}`);
  assert.match(withoutHome.stdout, /\bchanged:/);
  assert.deepEqual(fs.readFileSync(customDest), SOURCE_BYTES);

  const withoutHomeSecond = runInstall({ PI_EXT_DEST: customDest }, { dropHome: true });
  assert.equal(withoutHomeSecond.status, 0, `repeat PI_EXT_DEST without HOME failed: ${withoutHomeSecond.stderr}`);
  assert.match(withoutHomeSecond.stdout, /\bunchanged:/);

  // 4. Relative PI_EXT_DEST -> non-zero exit & stderr contains "install.sh FAILED:"
  const relRes = runInstall({ HOME: fakeHome, PI_EXT_DEST: "relative/cache-stats.ts" });
  assert.notEqual(relRes.status, 0, "relative PI_EXT_DEST must fail");
  assert.match(relRes.stderr, /install\.sh FAILED:/);

  // 5. Trailing slash PI_EXT_DEST -> non-zero exit & stderr contains "install.sh FAILED:"
  const slashRes = runInstall({ HOME: fakeHome, PI_EXT_DEST: `${path.join(tmpRoot, "slash-dir")}/` });
  assert.notEqual(slashRes.status, 0, "trailing slash PI_EXT_DEST must fail");
  assert.match(slashRes.stderr, /install\.sh FAILED:/);

  // 6. Existing directory as PI_EXT_DEST -> non-zero exit & stderr contains "install.sh FAILED:"
  const existingDir = path.join(tmpRoot, "existing-dir");
  fs.mkdirSync(existingDir, { recursive: true });
  const dirRes = runInstall({ HOME: fakeHome, PI_EXT_DEST: existingDir });
  assert.notEqual(dirRes.status, 0, "existing directory PI_EXT_DEST must fail");
  assert.match(dirRes.stderr, /install\.sh FAILED:/);

  // 7. Missing md5sum in PATH -> non-zero exit & stderr contains "install.sh FAILED:"
  const emptyBin = path.join(tmpRoot, "empty-bin");
  fs.mkdirSync(emptyBin, { recursive: true });
  const noMd5Res = runInstall({ HOME: fakeHome, PATH: emptyBin });
  assert.notEqual(noMd5Res.status, 0, "missing md5sum must fail");
  assert.match(noMd5Res.stderr, /install\.sh FAILED:/);

  // 8. Missing both HOME and PI_EXT_DEST -> non-zero exit & stderr contains "install.sh FAILED:"
  const noHomeRes = runInstall({}, { dropHome: true });
  assert.notEqual(noHomeRes.status, 0, "missing HOME without PI_EXT_DEST must fail");
  assert.match(noHomeRes.stderr, /install\.sh FAILED:/);

  // 9. Legacy cleanup: removes cache-guardian.ts and cache-guardian.ts.bak-* in dest dir
  const legacyDir = path.join(tmpRoot, "legacy-ext-dir");
  fs.mkdirSync(legacyDir, { recursive: true });
  const legacyMain = path.join(legacyDir, "cache-guardian.ts");
  const legacyBak1 = path.join(legacyDir, "cache-guardian.ts.bak-1700000000");
  const legacyBak2 = path.join(legacyDir, "cache-guardian.ts.bak-20260901");
  const unrelatedFile = path.join(legacyDir, "other-extension.ts");
  fs.writeFileSync(legacyMain, "// legacy");
  fs.writeFileSync(legacyBak1, "// legacy bak 1");
  fs.writeFileSync(legacyBak2, "// legacy bak 2");
  fs.writeFileSync(unrelatedFile, "// keep me");

  const legacyDest = path.join(legacyDir, "cache-stats.ts");
  const legacyRes = runInstall({ PI_EXT_DEST: legacyDest }, { dropHome: true });
  assert.equal(legacyRes.status, 0, `legacy cleanup run failed: ${legacyRes.stderr}`);
  assert.match(legacyRes.stdout, /\bchanged:/);
  assert.match(legacyRes.stdout, /removed legacy:/);
  assert.ok(!fs.existsSync(legacyMain), "cache-guardian.ts must be removed");
  assert.ok(!fs.existsSync(legacyBak1), "cache-guardian.ts.bak-* must be removed");
  assert.ok(!fs.existsSync(legacyBak2), "all cache-guardian.ts.bak-* must be removed");
  assert.ok(fs.existsSync(unrelatedFile), "unrelated extension file must remain");
  assert.deepEqual(fs.readFileSync(legacyDest), SOURCE_BYTES);

  console.log("All install-script tests passed (9 cases)!");
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
