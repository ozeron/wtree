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

```bash
# Clone or copy wtree.ts to your project
# Make it executable
chmod +x wtree.ts

# Link globally (optional)
bun link

# Or run directly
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
wtree create feature/new-feature
```

Creates a new worktree and runs setup commands defined in the config.

### Close a Worktree

```bash
wtree close feature/new-feature
```

Removes the specified worktree.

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
