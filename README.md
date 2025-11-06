# wtree

Simplified git worktree management tool with Cursor compatibility.

## Features

- Single-file CLI (~200 lines)
- Default config: `worktree.json`
- Cursor compatibility: Auto-detects `.cursor/worktrees.json`
- Automatic setup command execution
- Variable substitution support
- Zero external dependencies (uses Bun APIs)

## Installation

### Using bunx (recommended)

No installation needed! Run directly:

```bash
bunx wtree init
bunx wtree create feature/my-feature
```

### Global installation

```bash
# Install globally with Bun
bun install -g wtree

# Or link from source
git clone https://github.com/ozeron/wtree.git
cd wtree
bun link
```

### Local installation

```bash
# Clone and run directly
git clone https://github.com/ozeron/wtree.git
cd wtree
./wtree.ts <command>
```

## Usage

### Initialize Configuration

```bash
wtree init
```

Creates `worktree.json` with default configuration:

```json
{
  "dir": "../worktrees",
  "setup-worktree": [
    "bun install"
  ]
}
```

### List Worktrees

```bash
wtree list
```

Shows all existing git worktrees.

### Create a Worktree

```bash
# Branch from origin's default branch (main/master)
wtree create feature/new-feature

# Branch from a specific base branch
wtree create hotfix/urgent-fix develop
```

Creates a new worktree that branches from `origin/main` (or `origin/master`) by default. You can optionally specify a different base branch as the second argument.

The worktree will automatically run setup commands defined in your config.

**Note:** Having uncommitted changes in your current worktree is fine - each worktree has its own working directory.

### Close a Worktree

```bash
# Close any worktree by branch name
wtree close feature/new-feature

# Works with any existing worktree, even those not created by wtree
wtree close conductor/harare
```

Removes the specified worktree by finding it in `git worktree list`. **No config file required** - works with any existing worktree!

## Configuration

wtree uses Cursor-compatible configuration format. You can create either:
- `worktree.json` (default)
- `.cursor/worktrees.json` (Cursor IDE compatibility)

**Config precedence**: If `.cursor/worktrees.json` exists, it will be used. Otherwise, `worktree.json` is used.

### Configuration Format

```json
{
  "dir": "../worktrees",
  "setup-worktree": [
    "bun install",
    "cp $ROOT_WORKTREE_PATH/.env .env"
  ]
}
```

### Configuration Options

- **dir**: Where worktrees will be created (relative to repo root)
- **setup-worktree**: Commands to run after creating a worktree
  - Lines starting with `#` are skipped (comments)
  - `$ROOT_WORKTREE_PATH` is replaced with the main repository path

### Directory Configuration Examples

The `dir` field supports both **relative** (resolved from repo root) and **absolute** paths. Here are common patterns:

#### `"dir": "../worktrees"` (recommended)
Groups all worktrees in a dedicated folder:
```
/Users/you/code/
├── your-repo/           # Main repo
└── worktrees/           # All worktrees
    ├── feature-auth/
    └── bugfix-login/
```

#### `"dir": ".."`
Creates worktrees directly one level up:
```
/Users/you/code/
├── your-repo/           # Main repo
├── feature-auth/        # Worktree
└── bugfix-login/        # Worktree
```

#### `"dir": "./worktrees"`
Creates worktrees inside the repo (not recommended):
```
/Users/you/code/your-repo/
├── wtree.ts
└── worktrees/           # Worktrees inside repo
    ├── feature-auth/
    └── bugfix-login/
```

#### `"dir": "../../tmp/worktrees"`
Creates worktrees multiple levels up:
```
/Users/you/
├── code/your-repo/      # Main repo
└── tmp/worktrees/       # Worktrees 2 levels up
    ├── feature-auth/
    └── bugfix-login/
```

#### `"dir": "/tmp/worktrees"` (absolute path)
Uses an absolute path directly:
```
/tmp/worktrees/          # Worktrees at fixed location
├── feature-auth/
└── bugfix-login/

/Users/you/code/your-repo/  # Main repo (anywhere)
```
Useful for temporary worktrees or shared locations.

### Branching Behavior

wtree creates worktrees by branching from **origin's default branch** (typically `origin/main` or `origin/master`). This ensures you're always starting from the latest upstream code, regardless of what branch you're currently on.

**How it works:**
1. Detects your repository's default branch from `origin/HEAD`
2. Creates new branch from `origin/<default-branch>`
3. Sets up the worktree with the new branch

**Custom base branch:**
```bash
# Branch from a specific branch
wtree create feature/new-feature develop
```

**Why this matters:**
- ✅ Always start from a clean, up-to-date base
- ✅ Uncommitted changes in your current worktree don't affect new worktrees
- ✅ Multiple team members can work on different features independently

## Example Configuration

```json
{
  "dir": "../worktrees",
  "setup-worktree": [
    "# Node version management",
    "# fnm use",
    "# Install dependencies",
    "bun install",
    "# Copy environment file from main repo",
    "cp $ROOT_WORKTREE_PATH/.env .env",
    "# Run any custom setup",
    "make setup"
  ]
}
```

## Command Aliases

- `list` / `ls` - List worktrees
- `create` / `new` - Create a worktree
- `close` / `remove` / `rm` - Remove a worktree

## Requirements

- [Bun](https://bun.sh) runtime
- Git repository

## License

MIT
