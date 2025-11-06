#!/usr/bin/env bun

import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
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
  "setup-worktree"?: string[];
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

function findConfigPath(): string | null {
  // Check for Cursor config first (compatibility mode)
  if (existsSync(CURSOR_CONFIG_PATH)) {
    return CURSOR_CONFIG_PATH;
  }
  // Then check for default config
  if (existsSync(CONFIG_PATH)) {
    return CONFIG_PATH;
  }
  return null;
}

async function loadConfig(): Promise<Config> {
  const configPath = findConfigPath();

  if (!configPath) {
    error(`Config file not found. Run 'wtree init' first.`);
  }

  try {
    const file = Bun.file(configPath);
    return await file.json();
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
  const worktreeDir = resolve(repoRoot, config.dir ?? DEFAULT_CONFIG.dir);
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
  const setupCommands = config["setup-worktree"] ?? DEFAULT_CONFIG["setup-worktree"];
  if (setupCommands.length > 0) {
    log("\nRunning setup commands...", "blue");

    for (const cmd of setupCommands) {
      // Skip commented lines
      if (cmd.trim().startsWith("#")) {
        log(`  ${colors.gray}# ${cmd.trim().substring(1).trim()}${colors.reset}`, "gray");
        continue;
      }

      // Replace variables
      const processedCmd = cmd.replace(/\$ROOT_WORKTREE_PATH/g, repoRoot);

      log(`  $ ${processedCmd}`, "cyan");

      try {
        await $`cd ${worktreePath} && ${processedCmd}`.quiet();
        log(`    ✓ Success`, "green");
      } catch (e) {
        log(`    ✗ Failed: ${e}`, "red");
      }
    }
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
    log(`Removed worktree '${branch}'`, "green");
  } catch (e) {
    error(`Failed to remove worktree: ${e}`);
  }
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
  wtree help                         Show this help message

Config files (in order of precedence):
  .cursor/worktrees.json   Cursor compatibility mode (create command only)
  worktree.json            Default configuration (create command only)

Examples:
  wtree init
  wtree create feature/new-feature              # from origin/main (or master)
  wtree create hotfix/urgent develop            # from origin/develop
  wtree close feature/new-feature               # close any worktree
  wtree close conductor/harare                  # works even without config!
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
  case "help":
  case "--help":
  case "-h":
  case undefined:
    showHelp();
    break;
  default:
    error(`Unknown command: ${command}\nRun 'wtree help' for usage.`);
}
