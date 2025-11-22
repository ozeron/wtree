#!/usr/bin/env bun

import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { $ } from "bun";

// ANSI color codes
const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  blue: "\x1b[34m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

interface Config {
  dir?: string;
  "setup-worktree"?: string | string[];
  "setup-worktree-unix"?: string | string[];
  "setup-worktree-windows"?: string | string[];
  "worktree.cleanup.enabled"?: boolean;
  "worktree.cleanup.intervalHours"?: number;
  "worktree.cleanup.retentionDays"?: number;
  "worktree.cleanup.maxSizeGB"?: number;
}

interface NormalizedConfig {
  dir: string;
  setupCommands: string[];
  cleanup: {
    enabled: boolean;
    intervalHours: number;
    retentionDays: number;
    maxSizeGB: number;
  };
}

interface WorktreeMetadata {
  branch: string;
  path: string;
  createdAt: string;
  lastAccessed: string;
}

interface MetadataStore {
  worktrees: WorktreeMetadata[];
}

const CONFIG_PATH = "worktree.json";
const CURSOR_CONFIG_PATH = ".cursor/worktrees.json";
const DEFAULT_CONFIG = {
  dir: "../worktrees",
  "setup-worktree": ["bun install"],
} as const;

function log(message: string, color: keyof typeof colors = "reset") {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function error(message: string) {
  log(`Error: ${message}`, "red");
  process.exit(1);
}

function getOS(): "unix" | "windows" {
  return process.platform === "win32" ? "windows" : "unix";
}

async function findConfigPath(): Promise<string | null> {
  const repoRoot = await getRepoRoot();
  let worktreePath: string | null = null;

  // Try to detect if we're in a worktree
  try {
    const gitCommonDir = await $`git rev-parse --git-common-dir`.text();
    const currentGitDir = await $`git rev-parse --git-dir`.text();

    // If git-common-dir != git-dir, we're in a worktree
    if (gitCommonDir.trim() !== currentGitDir.trim()) {
      worktreePath = process.cwd();
    }
  } catch {
    // Not in a worktree, that's fine
  }

  // Search order (Cursor-compatible):
  const searchPaths: string[] = [];

  if (worktreePath) {
    // 1. Worktree configs first
    searchPaths.push(join(worktreePath, CURSOR_CONFIG_PATH), join(worktreePath, CONFIG_PATH));
  }

  // 2. Then repo root configs
  searchPaths.push(join(repoRoot, CURSOR_CONFIG_PATH), join(repoRoot, CONFIG_PATH));

  // Return first existing config
  for (const path of searchPaths) {
    if (existsSync(path)) {
      return path;
    }
  }

  return null;
}

async function resolveSetupCommands(config: Config, configPath: string): Promise<string[]> {
  const os = getOS();

  // Determine which setup config to use based on OS
  let setupValue: string | string[] | undefined;

  if (os === "unix" && config["setup-worktree-unix"]) {
    setupValue = config["setup-worktree-unix"];
  } else if (os === "windows" && config["setup-worktree-windows"]) {
    setupValue = config["setup-worktree-windows"];
  } else if (config["setup-worktree"]) {
    setupValue = config["setup-worktree"];
  } else {
    return DEFAULT_CONFIG["setup-worktree"];
  }

  // Handle script file vs inline commands
  if (typeof setupValue === "string") {
    // It's a script file path
    const scriptPath = resolve(join(configPath, "..", setupValue));

    if (!existsSync(scriptPath)) {
      error(`Setup script not found: ${scriptPath}`);
    }

    // Return script file as a single command
    return [scriptPath];
  }

  // It's an array of commands
  return setupValue;
}

async function loadConfig(): Promise<NormalizedConfig> {
  const configPath = await findConfigPath();

  if (!configPath) {
    error(`Config file not found. Run 'wtree init' first.`);
  }

  try {
    const file = Bun.file(configPath);
    const config: Config = await file.json();

    // Resolve setup commands
    const setupCommands = await resolveSetupCommands(config, configPath);

    // Normalize config
    return {
      dir: config.dir ?? DEFAULT_CONFIG.dir,
      setupCommands,
      cleanup: {
        enabled: config["worktree.cleanup.enabled"] ?? false,
        intervalHours: config["worktree.cleanup.intervalHours"] ?? 6,
        retentionDays: config["worktree.cleanup.retentionDays"] ?? 7,
        maxSizeGB: config["worktree.cleanup.maxSizeGB"] ?? 0,
      },
    };
  } catch (e) {
    error(`Failed to parse config file: ${e}`);
  }
}

async function getRepoRoot(): Promise<string> {
  try {
    const result = await $`git rev-parse --show-toplevel`.text();
    return result.trim();
  } catch {
    error("Not in a git repository");
  }
}

async function getDefaultBranch(): Promise<string> {
  try {
    // Try to get the default branch from origin
    const result = await $`git symbolic-ref refs/remotes/origin/HEAD`.text();
    const defaultBranch = result.trim().replace("refs/remotes/origin/", "");
    return defaultBranch;
  } catch {
    // Fallback to common defaults
    try {
      await $`git rev-parse --verify origin/main`.quiet();
      return "main";
    } catch {
      try {
        await $`git rev-parse --verify origin/master`.quiet();
        return "master";
      } catch {
        // Last resort: use current branch
        const current = await $`git branch --show-current`.text();
        return current.trim();
      }
    }
  }
}

async function getMetadataPath(): Promise<string> {
  const repoRoot = await getRepoRoot();
  return join(repoRoot, ".git", "wtree-metadata.json");
}

async function loadMetadata(): Promise<MetadataStore> {
  const metadataPath = await getMetadataPath();

  if (!existsSync(metadataPath)) {
    return { worktrees: [] };
  }

  try {
    const file = Bun.file(metadataPath);
    return await file.json();
  } catch {
    return { worktrees: [] };
  }
}

async function saveMetadata(metadata: MetadataStore): Promise<void> {
  const metadataPath = await getMetadataPath();
  await Bun.write(metadataPath, JSON.stringify(metadata, null, 2));
}

async function trackWorktree(branch: string, path: string): Promise<void> {
  const metadata = await loadMetadata();
  const now = new Date().toISOString();

  // Remove existing entry for this branch if any
  metadata.worktrees = metadata.worktrees.filter((wt) => wt.branch !== branch);

  // Add new entry
  metadata.worktrees.push({
    branch,
    path,
    createdAt: now,
    lastAccessed: now,
  });

  await saveMetadata(metadata);
}

// Update last accessed time for a worktree (currently unused, but available for future features)
async function _updateLastAccessed(branch: string): Promise<void> {
  const metadata = await loadMetadata();
  const worktree = metadata.worktrees.find((wt) => wt.branch === branch);

  if (worktree) {
    worktree.lastAccessed = new Date().toISOString();
    await saveMetadata(metadata);
  }
}

async function removeWorktreeMetadata(branch: string): Promise<void> {
  const metadata = await loadMetadata();
  metadata.worktrees = metadata.worktrees.filter((wt) => wt.branch !== branch);
  await saveMetadata(metadata);
}

async function getDirectorySize(dirPath: string): Promise<number> {
  try {
    const result = await $`du -sk ${dirPath}`.text();
    const sizeInKB = Number.parseInt(result.split("\t")[0], 10);
    return sizeInKB / 1024 / 1024; // Convert to GB
  } catch {
    return 0;
  }
}

async function cmdInit() {
  if (existsSync(CONFIG_PATH)) {
    log(`Config file already exists at ${CONFIG_PATH}`, "yellow");
    return;
  }

  if (existsSync(CURSOR_CONFIG_PATH)) {
    log(`Cursor config found at ${CURSOR_CONFIG_PATH}`, "yellow");
    log("Using existing Cursor configuration (compatibility mode)", "cyan");
    return;
  }

  await Bun.write(CONFIG_PATH, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`);
  log(`Created ${CONFIG_PATH}`, "green");
  log("\nDefault configuration:", "cyan");
  log(JSON.stringify(DEFAULT_CONFIG, null, 2), "gray");
}

async function cmdList() {
  try {
    const result = await $`git worktree list`.text();
    log("Git Worktrees:", "cyan");

    // Parse and colorize the output
    const lines = result.trim().split("\n");
    for (const line of lines) {
      // Match pattern: path commit [branch] status
      const match = line.match(/^(.+?)\s+([a-f0-9]+)\s+(\[.+?\])(\s+.+)?$/);

      if (match) {
        const [, path, commit, branch, status] = match;

        // Build colored output
        let output = `${path}  ${colors.gray}${commit}${colors.reset}  ${colors.green}${branch}${colors.reset}`;

        if (status) {
          // Highlight prunable in yellow
          const coloredStatus = status.replace(
            /prunable/g,
            `${colors.yellow}prunable${colors.reset}`,
          );
          output += coloredStatus;
        }

        console.log(output);
      } else {
        // Fallback for lines that don't match the pattern
        console.log(line);
      }
    }
  } catch (e) {
    error(`Failed to list worktrees: ${e}`);
  }
}

async function cmdCreate(branch?: string, baseBranch?: string) {
  if (!branch) {
    error("Branch name is required. Usage: wtree create <branch> [base-branch]");
  }

  const config = await loadConfig();
  const repoRoot = await getRepoRoot();
  const worktreeDir = resolve(repoRoot, config.dir);
  const worktreePath = join(worktreeDir, branch);

  // Check if worktree already exists
  if (existsSync(worktreePath)) {
    error(`Worktree already exists at ${worktreePath}`);
  }

  // Determine base branch
  const base = baseBranch || (await getDefaultBranch());
  log(`Branching from 'origin/${base}'...`, "gray");

  // Create worktree directory if it doesn't exist
  if (!existsSync(worktreeDir)) {
    await mkdir(worktreeDir, { recursive: true });
  }

  log(`Creating worktree for branch '${branch}'...`, "blue");

  try {
    // Create the worktree from the base branch
    await $`git worktree add ${worktreePath} -b ${branch} origin/${base}`.quiet();
    log(`Created worktree at ${worktreePath}`, "green");
  } catch (e) {
    error(`Failed to create worktree: ${e}`);
  }

  // Run setup commands
  const setupCommands = config.setupCommands;
  let setupFailed = false;

  if (setupCommands.length > 0) {
    log("\nRunning setup commands...", "blue");

    for (const cmd of setupCommands) {
      // Check if it's a script file (absolute path)
      if (isAbsolute(cmd)) {
        // It's a script file path
        log(`  Running script: ${cmd}`, "cyan");

        try {
          // Set environment variable and execute script
          const env = { ...process.env, ROOT_WORKTREE_PATH: repoRoot };
          await $`cd ${worktreePath} && ${cmd}`.env(env).quiet();
          log(`    ✓ Success`, "green");
        } catch (e: any) {
          log(`    ✗ Failed`, "red");
          if (e.stderr) {
            log(`      ${e.stderr.toString().trim()}`, "gray");
          }
          setupFailed = true;
        }
        continue;
      }

      // Skip commented lines
      if (cmd.trim().startsWith("#")) {
        log(`  ${colors.gray}# ${cmd.trim().substring(1).trim()}${colors.reset}`, "gray");
        continue;
      }

      // Replace variables (support both Unix $VAR and Windows %VAR% syntax)
      let processedCmd = cmd.replace(/\$ROOT_WORKTREE_PATH/g, repoRoot);
      processedCmd = processedCmd.replace(/%ROOT_WORKTREE_PATH%/g, repoRoot);

      log(`  $ ${processedCmd}`, "cyan");

      try {
        await $`cd ${worktreePath} && ${processedCmd}`.quiet();
        log(`    ✓ Success`, "green");
      } catch (e: any) {
        log(`    ✗ Failed`, "red");
        if (e.stderr) {
          log(`      ${e.stderr.toString().trim()}`, "gray");
        }
        setupFailed = true;
      }
    }
  }

  // Track worktree metadata
  await trackWorktree(branch, worktreePath);

  if (setupFailed) {
    log(`\n⚠️  Worktree created but some setup commands failed`, "yellow");
    log(`  cd ${worktreePath}`, "gray");
    process.exit(1);
  }

  log(`\nWorktree '${branch}' is ready!`, "green");
  log(`  cd ${worktreePath}`, "gray");
}

async function cmdClose(branch?: string) {
  if (!branch) {
    error("Branch name is required. Usage: wtree close <branch>");
  }

  log(`Looking for worktree '${branch}'...`, "blue");

  try {
    // Get list of all worktrees
    const result = await $`git worktree list --porcelain`.text();

    // Parse the worktree list to find the matching branch
    const worktrees = result.trim().split("\n\n");
    let worktreePath: string | null = null;

    for (const worktreeBlock of worktrees) {
      const lines = worktreeBlock.split("\n");
      const pathLine = lines.find((l) => l.startsWith("worktree "));
      const branchLine = lines.find((l) => l.startsWith("branch "));

      if (pathLine && branchLine) {
        const path = pathLine.replace("worktree ", "");
        const branchRef = branchLine.replace("branch ", "");
        const branchName = branchRef.replace("refs/heads/", "");

        if (branchName === branch) {
          worktreePath = path;
          break;
        }
      }
    }

    if (!worktreePath) {
      error(`Worktree with branch '${branch}' not found`);
    }

    // Check if it's the main worktree
    const repoRoot = await getRepoRoot();
    if (worktreePath === repoRoot) {
      error("Cannot remove the main worktree");
    }

    log(`Removing worktree at ${worktreePath}...`, "blue");
    await $`git worktree remove ${worktreePath}`.quiet();

    // Remove from metadata
    await removeWorktreeMetadata(branch);

    log(`Removed worktree '${branch}'`, "green");
  } catch (e) {
    error(`Failed to remove worktree: ${e}`);
  }
}

async function cmdPrune() {
  log("Pruning orphaned worktrees...", "blue");

  try {
    await $`git worktree prune -v`;
    log("Prune complete", "green");
  } catch (e) {
    error(`Failed to prune worktrees: ${e}`);
  }
}

async function cmdClean(dryRun = false) {
  const config = await loadConfig();

  if (!config.cleanup.enabled) {
    if (dryRun) {
      log("Cleanup is disabled in config, but running dry-run preview anyway...", "yellow");
    } else {
      log("Cleanup is disabled in config. Enable it by setting 'worktree.cleanup.enabled': true", "yellow");
      log("Or use --dry-run to preview what would be cleaned (ignores config).", "gray");
      return;
    }
  }

  const metadata = await loadMetadata();
  const now = new Date();

  log(dryRun ? "Preview: What would be cleaned" : "Cleaning old worktrees...", "blue");

  const toRemove: WorktreeMetadata[] = [];

  // Check retention days
  if (config.cleanup.retentionDays > 0) {
    for (const wt of metadata.worktrees) {
      const lastAccessed = new Date(wt.lastAccessed);
      const daysSinceAccess = (now.getTime() - lastAccessed.getTime()) / (1000 * 60 * 60 * 24);

      if (daysSinceAccess > config.cleanup.retentionDays) {
        // Check if worktree still exists and has no uncommitted changes
        if (existsSync(wt.path)) {
          try {
            const status = await $`cd ${wt.path} && git status --porcelain`.text();
            if (status.trim().length === 0) {
              toRemove.push(wt);
            } else {
              log(`  Skipping ${wt.branch} - has uncommitted changes`, "yellow");
            }
          } catch {
            // Worktree might be corrupted, add to removal list
            toRemove.push(wt);
          }
        }
      }
    }
  }

  // Check max size
  if (config.cleanup.maxSizeGB > 0) {
    let totalSize = 0;
    const worktreesWithSize: Array<WorktreeMetadata & { size: number }> = [];

    for (const wt of metadata.worktrees) {
      if (existsSync(wt.path)) {
        const size = await getDirectorySize(wt.path);
        totalSize += size;
        worktreesWithSize.push({ ...wt, size });
      }
    }

    if (totalSize > config.cleanup.maxSizeGB) {
      // Sort by last accessed (oldest first)
      worktreesWithSize.sort(
        (a, b) => new Date(a.lastAccessed).getTime() - new Date(b.lastAccessed).getTime(),
      );

      // Remove oldest until under limit
      for (const wt of worktreesWithSize) {
        if (totalSize <= config.cleanup.maxSizeGB) break;
        if (!toRemove.find((r) => r.branch === wt.branch)) {
          toRemove.push(wt);
          totalSize -= wt.size;
        }
      }
    }
  }

  if (toRemove.length === 0) {
    log("No worktrees to clean", "green");
    return;
  }

  log(`\nFound ${toRemove.length} worktree(s) to remove:`, "cyan");
  for (const wt of toRemove) {
    log(
      `  - ${wt.branch} (last accessed: ${new Date(wt.lastAccessed).toLocaleDateString()})`,
      "gray",
    );
  }

  if (dryRun) {
    log("\nDry run complete. Run 'wtree clean' to actually remove these worktrees.", "cyan");
    return;
  }

  // Remove worktrees
  for (const wt of toRemove) {
    try {
      log(`\nRemoving ${wt.branch}...`, "blue");
      if (existsSync(wt.path)) {
        await $`git worktree remove ${wt.path} --force`.quiet();
      }
      await removeWorktreeMetadata(wt.branch);
      log(`  ✓ Removed ${wt.branch}`, "green");
    } catch (e) {
      log(`  ✗ Failed to remove ${wt.branch}: ${e}`, "red");
    }
  }

  log("\nCleanup complete", "green");
}

function showHelp() {
  log("wtree - Simplified git worktree management", "cyan");
  console.log(`
Usage:
  wtree init                         Create worktree.json with defaults
  wtree list                         Show all worktrees
  wtree create <branch> [base]       Create a new worktree
                                     Branches from origin's default branch
                                     or specify a custom base branch
  wtree close <branch>               Remove any worktree by branch name
                                     Works with or without config file
  wtree prune                        Remove orphaned worktree entries
  wtree clean [--dry-run]            Clean old worktrees based on config
                                     Use --dry-run to preview
  wtree help                         Show this help message

Config files (in order of precedence):
  .cursor/worktrees.json   Cursor compatibility mode
  worktree.json            Default configuration

Examples:
  wtree init
  wtree create feature/new-feature              # from origin/main (or master)
  wtree create hotfix/urgent develop            # from origin/develop
  wtree close feature/new-feature               # close any worktree
  wtree prune                                    # clean up orphaned entries
  wtree clean --dry-run                          # preview cleanup
  wtree list
  `);
}

// Main
const args = process.argv.slice(2);
const command = args[0];
const arg1 = args[1];
const arg2 = args[2];

switch (command) {
  case "init":
    await cmdInit();
    break;
  case "list":
  case "ls":
    await cmdList();
    break;
  case "create":
  case "new":
    await cmdCreate(arg1, arg2);
    break;
  case "close":
  case "remove":
  case "rm":
    await cmdClose(arg1);
    break;
  case "prune":
    await cmdPrune();
    break;
  case "clean":
    if (arg1 && arg1 !== "--dry-run" && arg1 !== "-n") {
      error(`Unknown flag: ${arg1}\nSupported flags: --dry-run, -n`);
    }
    await cmdClean(arg1 === "--dry-run" || arg1 === "-n");
    break;
  case "help":
  case "--help":
  case "-h":
  case undefined:
    showHelp();
    break;
  default:
    error(`Unknown command: ${command}\nRun 'wtree help' for usage.`);
}
