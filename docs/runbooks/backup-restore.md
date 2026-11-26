# Backup and restore

- Back up local data: `pnpm db:backup` (writes an unencrypted dump to `backups/`, git-ignored, owner-readable).
- Prove a backup restores: `pnpm db:restore-test`. It compares every table's content, triggers and grants. Stop writers first.
- Roles are not in a dump. On a new server run `pnpm db:bootstrap` before restoring.
- Staging and production need managed, encrypted, point-in-time backups. This is not set up yet (decision D3).
