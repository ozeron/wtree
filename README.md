# wtree

A simple CLI for managing git worktrees. Works great with Cursor IDE.

## Why?

Ever been deep in feature work when an urgent bug comes up? Normally you'd have to:
- Stash your changes
- Switch branches
- Fix the bug
- Switch back
- Unstash
- Remember what you were doing...

With worktrees, you just spin up a fresh workspace:

```bash
wtree create hotfix/urgent-bug
cd ../worktrees/hotfix/urgent-bug
# Fix bug, commit, push
# Your original work is untouched
```

Each worktree is a separate working directory for the same repo. No more stashing.

## Quick Start

```bash
# Run without installing
bunx wtree init
bunx wtree create feature/new-feature

# Or install globally
bun install -g wtree
```

That's it. Now you have a new worktree at `../worktrees/feature/new-feature` ready to go.

## Common Commands

```bash
# See all your worktrees
wtree list

# Create a new worktree (branches from origin/main by default)
wtree create feature/my-feature

# Emergency hotfix from develop branch
wtree create hotfix/urgent develop

# Done with a worktree? Remove it
wtree close feature/my-feature
```

## Configuration

Run `wtree init` to create `worktree.json`:

```json
{
  "dir": "../worktrees",
  "setup-worktree": [
    "bun install",
    "cp $ROOT_WORKTREE_PATH/.env .env"
  ]
}
```

This tells wtree:
- Where to create worktrees (`dir`)
- What commands to run after creating one (`setup-worktree`)

The setup commands are super useful - no more manually running `npm install` in every new worktree.

### Where do worktrees go?

By default: `../worktrees/branch-name/`

So if your repo is at `/Users/you/code/my-app`, worktrees go in `/Users/you/code/worktrees/`.

You can change this:

```json
{
  "dir": ".."  // Put them directly next to the main repo
}
```

Or use an absolute path:

```json
{
  "dir": "/tmp/worktrees"  // Temporary location
}
```

### Setup Commands

These run automatically when you create a worktree:

```json
{
  "setup-worktree": [
    "# This is a comment - lines starting with # are skipped",
    "bun install",
    "cp $ROOT_WORKTREE_PATH/.env .env",
    "make setup"
  ]
}
```

`$ROOT_WORKTREE_PATH` gets replaced with your main repo's path.

## How It Works

When you run `wtree create feature/my-feature`:

1. Branches from `origin/main` (or `origin/master`)
2. Creates the worktree in your configured directory
3. Runs your setup commands
4. Done!

Your new worktree is completely clean - even if your current workspace has uncommitted changes. That's the magic of worktrees.

## Cursor IDE Support

If you use Cursor IDE, wtree will automatically detect and use `.cursor/worktrees.json` if it exists. Same format, just works.

## Notes

- `wtree close` works even without a config file - it'll close any worktree
- You can't accidentally delete your main workspace
- Branches are always created from origin, not your local branch
- Each worktree has its own working directory but shares the same .git folder

## Installation

**Recommended**: Just use `bunx wtree` - no installation needed.

**Global install**:
```bash
bun install -g wtree
```

**From source**:
```bash
git clone https://github.com/ozeron/wtree.git
cd wtree
bun link
```

## Requirements

- [Bun](https://bun.sh)
- Git with worktree support (Git 2.5+)

## License

MIT
