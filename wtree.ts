#!/usr/bin/env bun

import { existsSync } from "fs";
import { mkdir } from "fs/promises";
import { join, resolve, dirname } from "path";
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
const DEFAULT_CONFIG: Config = {
  dir: "../worktrees",
  "setup-worktree": ["bun install"],
};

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

  await Bun.write(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  log(`Created ${CONFIG_PATH}`, "green");
  log("\nDefault configuration:", "cyan");
  log(JSON.stringify(DEFAULT_CONFIG, null, 2), "gray");
}

async function cmdList() {
  try {
    const result = await $`git worktree list`.text();
    log("Git Worktrees:", "cyan");
    console.log(result);
  } catch (e) {
    error(`Failed to list worktrees: ${e}`);
  }
}

async function cmdCreate(branch?: string) {
  if (!branch) {
    error("Branch name is required. Usage: wtree create <branch>");
  }

  const config = await loadConfig();
  const repoRoot = await getRepoRoot();
  const worktreeDir = resolve(repoRoot, config.dir || DEFAULT_CONFIG.dir!);
  const worktreePath = join(worktreeDir, branch);

  // Check if worktree already exists
  if (existsSync(worktreePath)) {
    error(`Worktree already exists at ${worktreePath}`);
  }

  // Create worktree directory if it doesn't exist
  if (!existsSync(worktreeDir)) {
    await mkdir(worktreeDir, { recursive: true });
  }

  log(`Creating worktree for branch '${branch}'...`, "blue");

  try {
    // Create the worktree
    await $`git worktree add ${worktreePath} -b ${branch}`.quiet();
    log(`Created worktree at ${worktreePath}`, "green");
  } catch (e) {
    error(`Failed to create worktree: ${e}`);
  }

  // Run setup commands
  const setupCommands = config["setup-worktree"] || DEFAULT_CONFIG["setup-worktree"]!;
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

  const config = await loadConfig();
  const repoRoot = await getRepoRoot();
  const worktreeDir = resolve(repoRoot, config.dir || DEFAULT_CONFIG.dir!);
  const worktreePath = join(worktreeDir, branch);

  if (!existsSync(worktreePath)) {
    error(`Worktree not found at ${worktreePath}`);
  }

  log(`Removing worktree '${branch}'...`, "blue");

  try {
    await $`git worktree remove ${worktreePath}`.quiet();
    log(`Removed worktree at ${worktreePath}`, "green");
  } catch (e) {
    error(`Failed to remove worktree: ${e}`);
  }
}

function showHelp() {
  log("wtree - Simplified git worktree management", "cyan");
  console.log(`
Usage:
  wtree init               Create worktree.json with defaults
  wtree list               Show all worktrees
  wtree create <branch>    Create a new worktree for the branch
  wtree close <branch>     Remove a worktree
  wtree help               Show this help message

Config files (in order of precedence):
  .cursor/worktrees.json   Cursor compatibility mode
  worktree.json            Default configuration

Examples:
  wtree init
  wtree create feature/new-feature
  wtree close feature/new-feature
  wtree list
  `);
}

// Main
const args = process.argv.slice(2);
const command = args[0];
const arg1 = args[1];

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
    await cmdCreate(arg1);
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
