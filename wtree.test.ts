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
});
