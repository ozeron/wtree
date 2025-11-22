import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";

const TEST_DIR = "/tmp/wtree-test";
const TEST_REMOTE = join(TEST_DIR, "remote.git");
const TEST_REPO = join(TEST_DIR, "test-repo");
const CONFIG_PATH = join(TEST_REPO, "worktree.json");
const WTREE_CMD = join(process.cwd(), "wtree.ts");

describe("wtree", () => {
  beforeEach(async () => {
    // Clean up and create test directory
    if (existsSync(TEST_DIR)) {
      rmSync(TEST_DIR, { recursive: true, force: true });
    }
    mkdirSync(TEST_DIR, { recursive: true });

    // Create a bare remote repo
    await $`git init --bare ${TEST_REMOTE}`.quiet();

    // Clone the remote to create test repo
    await $`cd ${TEST_DIR} && git clone ${TEST_REMOTE} test-repo`.quiet();
    await $`cd ${TEST_REPO} && git config user.email "test@test.com" && git config user.name "Test User"`.quiet();
    await $`cd ${TEST_REPO} && git config commit.gpgsign false`.quiet();

    // Create initial commit and push to origin
    writeFileSync(join(TEST_REPO, "README.md"), "# Test");
    await $`cd ${TEST_REPO} && git add . && git commit -m "Initial commit"`.quiet();
    await $`cd ${TEST_REPO} && git push -u origin main || git push -u origin master`.quiet();
  });

  afterEach(() => {
    // Clean up
    if (existsSync(TEST_DIR)) {
      rmSync(TEST_DIR, { recursive: true, force: true });
    }
  });

  test("init creates worktree.json", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    expect(existsSync(CONFIG_PATH)).toBe(true);

    const config = JSON.parse(await Bun.file(CONFIG_PATH).text());
    expect(config.dir).toBe("../worktrees");
    expect(config["setup-worktree"]).toEqual(["bun install"]);
  });

  test("init with existing config shows warning", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    const result = await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.text();
    expect(result).toContain("already exists");
  });

  test("list shows current worktree", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    const result = await $`cd ${TEST_REPO} && ${WTREE_CMD} list`.text();
    expect(result).toContain("Git Worktrees:");
    expect(result).toContain(TEST_REPO);
  });

  test("create command requires branch name", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    try {
      await $`cd ${TEST_REPO} && ${WTREE_CMD} create`;
      expect(false).toBe(true); // Should not reach here
    } catch (e) {
      const stderr = e.stderr ? e.stderr.toString() : "";
      const stdout = e.stdout ? e.stdout.toString() : "";
      const output = stderr + stdout;
      expect(output).toContain("Branch name is required");
    }
  });

  test("create creates new worktree", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Update config to not run bun install (which would fail in test)
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create test-branch`.quiet();

    const worktreePath = join(TEST_DIR, "worktrees", "test-branch");
    expect(existsSync(worktreePath)).toBe(true);
  });

  test("close removes worktree", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Update config to not run setup commands
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create test-branch`.quiet();

    const worktreePath = join(TEST_DIR, "worktrees", "test-branch");
    expect(existsSync(worktreePath)).toBe(true);

    await $`cd ${TEST_REPO} && ${WTREE_CMD} close test-branch`.quiet();
    expect(existsSync(worktreePath)).toBe(false);
  });

  test("supports cursor config format", async () => {
    const cursorDir = join(TEST_REPO, ".cursor");
    mkdirSync(cursorDir, { recursive: true });

    const cursorConfigPath = join(cursorDir, "worktrees.json");
    writeFileSync(
      cursorConfigPath,
      JSON.stringify({
        dir: "../.worktrees",
        "setup-worktree": ["echo test"],
      }),
    );

    // Should use cursor config instead of creating new one
    const result = await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.text();
    expect(result).toContain("Cursor config found");
    expect(existsSync(CONFIG_PATH)).toBe(false);
  });

  test("config with absolute path works", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    const absPath = join(TEST_DIR, "absolute-worktrees");
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: absPath,
        "setup-worktree": [],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create abs-test`.quiet();

    const worktreePath = join(absPath, "abs-test");
    expect(existsSync(worktreePath)).toBe(true);
  });

  test("OS-specific config support", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Create OS-specific config
    const platform = process.platform === "win32" ? "windows" : "unix";
    const configKey = `setup-worktree-${platform}`;

    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        [configKey]: ["echo 'OS-specific setup'"],
        "setup-worktree": ["echo 'Generic setup'"],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create os-test`.quiet();

    const worktreePath = join(TEST_DIR, "worktrees", "os-test");
    expect(existsSync(worktreePath)).toBe(true);
  });

  test("script file support", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Create a test script with absolute path
    const cursorDir = join(TEST_REPO, ".cursor");
    mkdirSync(cursorDir, { recursive: true });

    const scriptPath = join(cursorDir, "setup.sh");
    writeFileSync(scriptPath, "#!/bin/bash\ntouch test-output.txt\n");
    await $`chmod +x ${scriptPath}`.quiet();

    // Update config to use absolute script path
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [scriptPath],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create script-test`.quiet();

    const worktreePath = join(TEST_DIR, "worktrees", "script-test");
    expect(existsSync(worktreePath)).toBe(true);
    expect(existsSync(join(worktreePath, "test-output.txt"))).toBe(true);
  });

  test("config search path priority", async () => {
    // Create config in repo root
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Verify it finds the config
    await $`cd ${TEST_REPO} && ${WTREE_CMD} create search-test`.quiet();
    const worktreePath = join(TEST_DIR, "worktrees", "search-test");
    expect(existsSync(worktreePath)).toBe(true);
  });

  test("cleanup: prune command", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Update config
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
      }),
    );

    // Create and manually delete a worktree
    await $`cd ${TEST_REPO} && ${WTREE_CMD} create prune-test`.quiet();
    const worktreePath = join(TEST_DIR, "worktrees", "prune-test");

    rmSync(worktreePath, { recursive: true, force: true });

    // Prune should clean up the entry
    await $`cd ${TEST_REPO} && ${WTREE_CMD} prune`.quiet();

    // Verify it's gone from git worktree list
    const list = await $`cd ${TEST_REPO} && git worktree list`.text();
    expect(list).not.toContain("prune-test");
  });

  test("cleanup: dry-run mode", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
        "worktree.cleanup.enabled": true,
        "worktree.cleanup.retentionDays": 0,
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create cleanup-test`.quiet();

    // Dry run should not actually remove
    await $`cd ${TEST_REPO} && ${WTREE_CMD} clean --dry-run`.quiet();

    const worktreePath = join(TEST_DIR, "worktrees", "cleanup-test");
    expect(existsSync(worktreePath)).toBe(true);
  });

  test("metadata tracking on create", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create meta-test`.quiet();

    // Check metadata file exists
    const metadataPath = join(TEST_REPO, ".git", "wtree-metadata.json");
    expect(existsSync(metadataPath)).toBe(true);

    const metadata = JSON.parse(await Bun.file(metadataPath).text());
    expect(metadata.worktrees).toBeArrayOfSize(1);
    expect(metadata.worktrees[0].branch).toBe("meta-test");
  });

  test("metadata cleanup on close", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create meta-close-test`.quiet();
    await $`cd ${TEST_REPO} && ${WTREE_CMD} close meta-close-test`.quiet();

    // Check metadata file is updated
    const metadataPath = join(TEST_REPO, ".git", "wtree-metadata.json");
    const metadata = JSON.parse(await Bun.file(metadataPath).text());
    expect(metadata.worktrees.find((wt) => wt.branch === "meta-close-test")).toBeUndefined();
  });

  test("Bug #1: create with failing setup command shows warning and exits with error", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Create config with a command that will fail
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": ["exit 1"],
      }),
    );

    try {
      await $`cd ${TEST_REPO} && ${WTREE_CMD} create fail-test`;
      expect(false).toBe(true); // Should not reach here
    } catch (e) {
      const stderr = e.stderr ? e.stderr.toString() : "";
      const stdout = e.stdout ? e.stdout.toString() : "";
      const output = stderr + stdout;

      // Should show warning about failed setup
      expect(output).toContain("⚠️");
      expect(output).toContain("setup commands failed");

      // Worktree should still be created
      const worktreePath = join(TEST_DIR, "worktrees", "fail-test");
      expect(existsSync(worktreePath)).toBe(true);
    }
  });

  test("Bug #3: Windows variable replacement in commands", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    // Create config with Windows-style variable
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": ["echo %ROOT_WORKTREE_PATH% > windows-var-test.txt"],
      }),
    );

    await $`cd ${TEST_REPO} && ${WTREE_CMD} create windows-var-test`.quiet();

    const worktreePath = join(TEST_DIR, "worktrees", "windows-var-test");
    const outputFile = join(worktreePath, "windows-var-test.txt");

    // Check that the file was created with the replaced variable
    expect(existsSync(outputFile)).toBe(true);
    const content = await Bun.file(outputFile).text();
    expect(content.trim()).toContain(TEST_REPO);
  });

  test("Bug #4: clean --dry-run with disabled config shows appropriate message", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
        "worktree.cleanup.enabled": false,
      }),
    );

    const result = await $`cd ${TEST_REPO} && ${WTREE_CMD} clean --dry-run`.text();

    // Should mention that cleanup is disabled but running anyway
    expect(result).toContain("disabled");
    expect(result).toContain("dry-run");
  });

  test("Bug #5: clean with invalid flag shows error", async () => {
    await $`cd ${TEST_REPO} && ${WTREE_CMD} init`.quiet();

    writeFileSync(
      CONFIG_PATH,
      JSON.stringify({
        dir: "../worktrees",
        "setup-worktree": [],
      }),
    );

    try {
      await $`cd ${TEST_REPO} && ${WTREE_CMD} clean --invalid-flag`;
      expect(false).toBe(true); // Should not reach here
    } catch (e) {
      const stderr = e.stderr ? e.stderr.toString() : "";
      const stdout = e.stdout ? e.stdout.toString() : "";
      const output = stderr + stdout;

      expect(output).toContain("Unknown flag");
      expect(output).toContain("--invalid-flag");
    }
  });
});
