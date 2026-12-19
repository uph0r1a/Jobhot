# Runbook: backups and the restore drill (DEP-07, GO-04)

An untested backup is not a backup. This is the order to set it up in, and the drill that proves it. About two hours the first time. Nothing here is run by the
agent: it needs your server, your storage account and your own machine.

What exists in the repository (all tested by `bash scripts/backup-offsite.test.sh`, except the parts that need your server):

| File | What it does |
|---|---|
| `scripts/db-backup.sh`, `scripts/db-restore.sh` (`make backup`, `make restore`) | the checked dump and the guarded restore of the database alone; proved against MariaDB by `make backup-check` |
| `scripts/backup-offsite.sh` | one run = one encrypted bundle (database dump + uploaded files + manifest with checksums), uploaded, verified, alerted on failure |
| `scripts/restore-offsite.sh` | the restore drill and the real restore from a bundle, on a machine that has the private key |
| `deploy/systemd/jobhot-backup.service`, `.timer` | the schedule (02:30 UTC every night, catches up a missed run) |
| `deploy/backup.env.example` | every setting, with examples |

## 1. Make the key pair (on your own machine, not the server)

```bash
gpg --quick-generate-key "jobhot backups <you@example.com>" default default never    # choose a strong passphrase
gpg --armor --export you@example.com > backup-public.asc                              # this goes on the server
gpg --armor --export-secret-keys you@example.com > backup-private.asc                 # this does NOT
```

Keep `backup-private.asc` and its passphrase in two places you control (a password manager and a printed copy in a safe place). **If you lose the private key,
every backup is unreadable.** The script refuses to start when the file it is given holds a private key.

## 2. Pick the storage and the alerts

- **Off-server storage:** a bucket or a storage box at a different provider from the server (a copy at the same provider and in the same account is lost with it).
  Any S3-compatible bucket, Backblaze B2, or an SSH storage box works. With rclone: `rclone config`, then `rclone lsd remote:` must list it.
- **Retention off the server:** set it on the storage, not in the script: a lifecycle rule that keeps the last 30 daily bundles (about one month), and, if the
  provider offers it, object lock or versioning so a compromised server cannot delete the history. The script keeps only the newest `BACKUP_KEEP_LOCAL` (3) here.
- **Alerts:** create a check at a dead-man's-switch service (healthchecks.io or similar) with a 26-hour period and put its URL in `BACKUP_PING_URL`: it alerts when a
  run fails (`/fail`) **and** when no run happened at all. `BACKUP_ALERT_CMD` can add a second route (an e-mail or chat message command).

## 3. Install on the server

```bash
sudo install -d -m 700 /etc/jobhot /var/backups/jobhot
sudo cp backup-public.asc /etc/jobhot/backup-public.asc
sudo install -m 600 -o root /opt/jobhot/deploy/backup.env.example /etc/jobhot/backup.env && sudoedit /etc/jobhot/backup.env
sudo apt install gnupg                                     # plus rclone or rsync, whichever the upload command uses
docker volume inspect jobhot-prod_api-files --format '{{ .Mountpoint }}'     # the value for BACKUP_FILES_DIR
```

The server needs no database client: `DB_EXEC` runs the dump inside the `db` container, which reads its own root password. Then try it once by hand:

```bash
sudo bash /opt/jobhot/scripts/backup-offsite.sh            # prints the bundle path; the ping and the upload both happened
```

Then the schedule:

```bash
sudo cp /opt/jobhot/deploy/systemd/jobhot-backup.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now jobhot-backup.timer
systemctl list-timers jobhot-backup.timer                  # the next run is listed
```

## 4. Make sure a failure really alerts you

```bash
sudo BACKUP_UPLOAD_CMD=false bash /opt/jobhot/scripts/backup-offsite.sh      # must exit 1, and you must receive the alert and see the check turn red
```

If nothing reaches you, fix that before going on.

## 5. The restore drill (the part that makes it a backup)

On **your own machine**, with the private key in your keyring (`gpg --import backup-private.asc`):

1. Fetch the newest bundle **from the off-server storage, not from the server**: `rclone copy remote:jobhot-backups/ ./drill/ --include "jobhot-*.tar.gpg*"`.
2. `bash scripts/restore-offsite.sh --verify-only drill/jobhot-<stamp>.tar.gpg`: checks the checksum, decrypts, checks the manifest, the dump and the files archive; touches nothing.
3. A real restore on a **scratch copy of the stack** (a second compose project such as `jobhot-drill`, or a throw-away server), never first on production:
   `DB_EXEC="env JOBHOT_TAG=drill docker compose -p jobhot-drill --env-file deploy/drill.env -f deploy/docker-compose.yml exec -T db" CONFIRM=jobhot RESTORE_FILES_DIR=<the drill stack's api-files volume path> bash scripts/restore-offsite.sh drill/jobhot-<stamp>.tar.gpg`.
4. Open the drill site: sign in, see the jobs, open a CV and an avatar that were uploaded before the backup, check that the row counts printed by the restore make sense.
5. Write the date, the bundle name, how long it took and what you saw in the `GO-04` details in `TEST.md`.

A real restore on production is the same command against the production project; `scripts/db-restore.sh` asks for `CONFIRM=jobhot` and takes a safety copy first, and
the files directory must be empty (or `RESTORE_FILES_FORCE=1`).

## 6. Repeat

Do the drill again after any change of server, storage, key or `Storage__Path`, and at least every quarter. A check that has not been looked at for a year is a guess.
