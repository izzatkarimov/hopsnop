# Deploying Hopsnop

One Linux server (Ubuntu 24.04 LTS, x86_64, 4 GB RAM, in the EU) running
Docker Compose. Every command below is run on the server unless it says
otherwise. `deploy/test/` proves all of this on a laptop first
([deploy/test/README.md](test/README.md)).

```
internet ──► Caddy :80 :443 ──┬──► frontend (Next.js)       hopsnop.com
             TLS, HSTS         └──► api (FastAPI) ──► postgres   api.hopsnop.com
                                      └──► Resend (email)
```

| File | What it is |
| --- | --- |
| `compose.yml` | The services. Only Caddy publishes ports (80 and 443). PostgreSQL is on an internal network with no port; the frontend can't reach anything but Caddy |
| `caddy/` | Caddy's image and its `Caddyfile`: certificates, HSTS, the `www` redirect |
| `.env.example` | Every setting and secret, with how to make each. Copied to `.env` (never committed) |
| `deploy.sh` | A deploy: backup, `git pull`, build, migrations, new containers |
| `backup.sh`, `restore.sh` | The database and the pictures, out and back in |
| `offsite.sh`, `offsite.env.example` | The encrypted off-site copy of the backups, with restic, and its settings' template |
| `alert.sh`, `alert.env.example` | The alert sent when a timed unit fails, and its settings' template |
| `systemd/` | Timers for the hourly retention purge, the nightly backup and its off-site copy; the failure alert |
| `../backend/Dockerfile`, `../frontend/Dockerfile` | The images: pinned base images, non-root users, no secrets in any layer |

Every container runs as a user other than root, with a read-only file system,
every Linux capability dropped and `no-new-privileges`.

## Why `api.hopsnop.com`

The security design already assumes it ([Cookie and
CSRF](../backend/README.md#cookie-and-csrf)): the pages and the API on one site
but two hosts. The session cookie (`__Host-hopsnop_session`) then belongs to
`api.hopsnop.com` alone and never reaches the Next.js server; `SameSite=Lax`,
the Origin check and CORS work as written, with `FRONTEND_URL=https://hopsnop.com`.
A path such as `hopsnop.com/api` would put both on one origin: the cookie would
go with every page request, and the proxy would have to strip the prefix.

## DNS at Namecheap

Domain List → hopsnop.com → Advanced DNS. Add, with TTL Automatic:

| Type | Host | Value |
| --- | --- | --- |
| A | `@` | the server's IPv4 address |
| A | `www` | the server's IPv4 address |
| A | `api` | the server's IPv4 address |
| CAA | `@` | `0 issue "letsencrypt.org"` |

- **Leave every Resend record as it is** (`resend._domainkey`, `send` MX and
  TXT, `_dmarc`) and any MX record. None of the records above touches them.
- Delete Namecheap's parking records if they are there: `CNAME www
  parkingpage.namecheap.com` and the `URL Redirect` on `@`.
- AAAA records (IPv6), for the same three hosts, only if the server really
  answers on IPv6 (`curl -6 https://hopsnop.com` works from elsewhere). Let's
  Encrypt tries IPv6 first, so a wrong AAAA record stops certificates.
- The CAA record lets only Let's Encrypt issue certificates for the domain;
  Caddy is set to use it alone.

`dig +short hopsnop.com api.hopsnop.com www.hopsnop.com` (on your own
computer) shows the address three times once the records are live.

## First setup of the server

Log in as root with what the provider gave you, then:

```bash
apt update && apt full-upgrade -y
timedatectl set-timezone UTC

# A user of your own; root won't log in any more.
adduser deploy                    # asks for a password, which sudo will ask for
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy   # the provider's key, if root has one
```

If root had no key: on your computer, `ssh-copy-id deploy@SERVER`. Then log in
as `deploy` **in a second terminal** and keep the first one open until the
next step works.

**SSH keys only**, no passwords and no root:

```bash
sudo tee /etc/ssh/sshd_config.d/10-hopsnop.conf << 'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
sudo sshd -t && sudo systemctl restart ssh
```

**Firewall**, SSH, HTTP and HTTPS only:

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw enable
```

Docker writes its own firewall rules for published ports, past `ufw`. That is
why `compose.yml` publishes 80 and 443 and nothing else: never add a `ports:`
anywhere else.

**Security updates**, installed every day, with a reboot at 04:30 UTC when one
needs it (after the 03:30 backup; the containers start again by themselves):

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades      # answer Yes
sudo tee /etc/apt/apt.conf.d/52hopsnop << 'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF
```

**Docker**, from Docker's own repository
([docs.docker.com/engine/install/ubuntu](https://docs.docker.com/engine/install/ubuntu/)):

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" |
  sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker deploy    # log out and in again
```

Membership of the `docker` group is as good as root on this machine: keep it
to `deploy`.

**Folders**:

```bash
sudo install -d -o deploy -g deploy -m 755 /srv/hopsnop
sudo install -d -o deploy -g deploy -m 700 /srv/hopsnop-backups
```

## First deploy

```bash
git clone https://github.com/izzatkarimov/hopsnop.git /srv/hopsnop   # a read-only deploy key if it is private
cd /srv/hopsnop/deploy
cp .env.example .env && chmod 600 .env
nano .env       # fill in every empty value; each says how to make it
```

Keep a copy of `.env` in a password manager. `TWO_FACTOR_KEY` cannot be made
again: without it a restored database has no usable two-factor secret.

```bash
./deploy.sh --no-pull
docker compose ps          # postgres, api, frontend, caddy: healthy
```

Caddy gets the certificates within a minute of starting. Open
<https://hopsnop.com>, register, and check that the email arrives. Then the
timers:

```bash
sudo cp systemd/hopsnop-* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now hopsnop-purge.timer hopsnop-backup.timer hopsnop-offsite.timer
systemctl list-timers 'hopsnop-*'
sudo systemctl start hopsnop-purge.service && journalctl -u hopsnop-purge -n 30
```

Read the periods that last command prints, and what it removed
([Retention purge](#retention-purge)): from here on it removes every hour.
`hopsnop-offsite` does nothing until it is set up ([Off-site copy](#off-site-copy)),
and alerts go nowhere until a URL is set ([Failure alerts](#failure-alerts)).

## Later deploys

```bash
cd /srv/hopsnop/deploy && ./deploy.sh
```

It takes a lock that the purge and the backup also take, backs up, pulls
`main`, builds, runs the migrations **on their own**, and only if they succeed
replaces the containers (`up --wait` returns once they are healthy). If a
migration fails, nothing is replaced and the running API stays. While a
migration runs, the previous API is still serving, so a migration must keep
working with the code of the release before it (add a column, then use it a
release later; drop it a release after it is unused).

## Logs

```bash
docker compose logs --tail 100 api        # or frontend, caddy, postgres
journalctl -u hopsnop-purge -u hopsnop-backup -u hopsnop-offsite --since today
systemctl --failed                        # a timed unit that failed stays listed here
```

Each container's log is rotated at 10 MB, three files kept.

**No access logs, on purpose.** Neither Caddy nor uvicorn (`--no-access-log`)
writes a line per request, so no client address and no path (`/users/NAME/…`)
is written anywhere: data minimisation, in line with the application storing
no address ([Data protection](../backend/README.md#data-protection)). Errors and
warnings are still logged. What it costs: after an incident the logs can't
say who sent which requests, from where, or in what order. If that is ever
needed, add Caddy's `log` directive to a site for a limited time, note why,
and remove it again.

## Rollback

1. Find the last good commit: `git log --oneline`.
2. If the release you are leaving added migrations, undo them first, with
   the current image, which knows how:
   `docker compose run --rm migrate alembic downgrade REVISION`, where
   REVISION is the newest file of `backend/alembic/versions/` at the good
   commit (`git show GOOD:backend/alembic/versions`). If a downgrade would
   lose data, restore the backup that `deploy.sh` took before the deploy
   instead ([Restoring](#restoring)).
3. `git checkout GOOD && ./deploy.sh --no-pull`.
4. Fix forward on `main`, then `git checkout main && ./deploy.sh`.

## Backups

`backup.sh` runs every night at 03:30 UTC and before every deploy. It writes
`/srv/hopsnop-backups/<UTC time>/` with `database.dump` (`pg_dump`, custom
format), `images.tar.gz` (the pictures) and `SHA256SUMS`, readable by `deploy`
only. The API is paused for the few
seconds it takes, so requests wait rather than fail, and no row can lose its
picture between the dump and the archive. Docker then reports the API
unhealthy until its next healthcheck, up to 30 seconds later, and the script
waits for that before it ends, so a deploy after it finds a healthy API. A
dump that `pg_restore` can't read fails the backup.

**Backups are deleted before they are 7 days old, provided one runs every
day.** Before it writes anything, `backup.sh` removes every folder whose name
is dated `BACKUP_KEEP_DAYS − 1` days ago (UTC) or earlier; the default,
`BACKUP_KEEP_DAYS=7`, leaves six nightly copies. The date in the name decides,
not the folder's modification time, so a copied folder keeps its age; a name
that isn't a real date, or a date in the future, is left alone. Deleting comes
first on purpose: a server that was off for more than `BACKUP_KEEP_DAYS − 1`
days and then fails its first backup is left with no copy at all.

**An off-site copy is needed as well**: a backup on the same disk goes with
the server or the provider account. [Off-site copy](#off-site-copy) sets one
up.

Not in the backup, on purpose: `deploy/.env`. Keep it in a password manager.
A stolen backup without it leaves the two-factor secrets encrypted.

A deleted account stays in the backups until they are deleted: under 7 days,
here and off-site. The privacy notice (`/privacy`) says so, and that there are
no off-site copies, until `offsite_copies` is switched on
([Off-site copy](#off-site-copy), Going live).

**The notice states this deployment's periods.** They are in
`frontend/content/privacy/facts.json`, which `backend/tests/test_privacy_notice.py`
checks against the settings' defaults, `compose.yml` (the purge, unverified
accounts, log rotation), the timers, `backup.sh` and `offsite.sh`. A period set in `.env` is
beyond that test: change the notice with it.

## Off-site copy

`offsite.sh` keeps an encrypted copy of the backups at another provider, with
[restic](https://restic.net), so that losing the server, its disk or the
hosting account doesn't lose the backups. **It is off until it is set up**:
without `/etc/hopsnop/offsite.env` it says so and succeeds, and restic needn't
be installed.

`hopsnop-offsite.timer` runs it at 03:45 UTC, after the backup, under the lock
the backup, the purge and deploys share (a deploy waits for an upload). It is a
unit of its own: a failed upload doesn't stop the local backup or its
deletions, and a failed local backup doesn't stop the off-site deletions. Each
night, in this order:

1. **Forget and prune.** Every snapshot dated (UTC) `BACKUP_KEEP_DAYS − 1` days
   ago or earlier is forgotten, by the same rule and default as `backup.sh`,
   then `restic prune --max-unused 0` runs, whatever happened to the local
   backup.
2. **Upload** every finished local folder that isn't off-site yet (those taken
   before a deploy go the next night), each as a snapshot tagged and dated with
   the folder's name. A folder whose `SHA256SUMS` doesn't match isn't uploaded
   and fails the run; one without `SHA256SUMS`, from a failed backup, is skipped.
3. **Check.** `restic check` every night reads the index and the structure (a
   few MB, no file contents). On Sundays `restic check --read-data` downloads
   and verifies every pack: the whole repository, about six nights of dump and
   pictures. Mind the provider's download price.

Any step failing fails the unit, which sends an alert if one is set up
([Failure alerts](#failure-alerts)).

**How the copies really go before they are 7 days old**, provided it runs every
day. `restic forget` removes only a snapshot's record. `restic prune` then
deletes the data no snapshot uses, but by default leaves up to 5% unused data
in packs that are still partly used, where a forgotten snapshot's data could
stay. `--max-unused 0` repacks every such pack, so nothing of a forgotten
snapshot remains, except bytes identical to a newer one's, which belong to that
newer backup. Snapshots go by their own date, never by what is left on the
server, so wiped local backups don't take the off-site ones with them. Not
`--keep-within`: it counts back from the newest snapshot, not from now, and
would keep everything once uploads stopped.

**What the provider must not keep.** Prune deletes files; anything at the
provider that keeps a deleted file keeps the data past 7 days, beyond what
restic can see:

| Type | Set up | Keep off |
| --- | --- | --- |
| Backblaze B2 | The native backend (`b2:`), with an application key for this bucket only that has `deleteFiles`: restic then deletes every version of a file. Without `deleteFiles` it only hides them. Not B2's S3 API: there a delete only hides the file | Object Lock. Lifecycle: "Keep only the last version of the file", in case a file was ever only hidden |
| S3-compatible bucket | A key for this bucket only | Versioning, never turned on (once on, it can only be suspended, and old versions stay), object lock, replication, any trash or soft delete |
| SFTP storage box (Hetzner's, for one) | A sub-account limited to one folder | Snapshots of the box: no automatic snapshot plan and no manual snapshots |

Any other provider: whatever keeps a deleted file, keep it off. In the EU, the
copies stay under the GDPR without a transfer abroad.

**What the server's delete rights protect against, and what they don't.** The
server can delete the copies; it has to, to prune them on time. So the copies
survive the loss of the server, its disk or the hosting account, and a mistake
that deletes the local backups. They don't survive someone who controls the
server as `deploy` or root: with `offsite.env` they can read and delete the
copies too. Append-only storage or object lock would stop that, but then
nothing on the server could delete a copy before it is 7 days old, and the
privacy notice would be wrong.

**Secrets.** `/etc/hopsnop/offsite.env`, root's alone (mode 600), holds the
repository, its password and the provider's key. systemd reads it and hands
the values to `offsite.sh`, which never prints them. Never put them in the
repository, `compose.yml` or `deploy/.env`. Being root's keeps them out of `git`,
out of copies of `/srv` and out of a leaked `.env`. While the unit runs they
are in a process of `deploy`, which is in the `docker` group, as good as root:
the file doesn't stop someone who already is `deploy`.

**Without the restic password the copies can never be read again, by anyone.**
It is the only key, and there is no reset. Keep it in a password manager, off
this server, next to `deploy/.env`: a lost server takes `offsite.env` with it.

### Setting it up

**restic 0.20.0** (released 2026-11-19), the release binary checked against its
SHA-256, not Ubuntu's package: 24.04 has 0.16.4, without 0.20.0's two fixes to
`restore` (a crafted snapshot could make it write outside its target; with
`--ownership-by-name`, files given to root when a name wasn't found). The checksum is from the
release's `SHA256SUMS`, whose signature checked out against restic's key,
`CF8F 18F2 8445 7597 3F79 D4E1 91A6 868B D3F7 A907`. Never run
`restic self-update`: it would skip the 14-day rule.

```bash
cd /tmp
curl -fsSLO https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_linux_amd64.bz2
echo "0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7  restic_0.20.0_linux_amd64.bz2" > restic.sha256
sha256sum --check restic.sha256 && bunzip2 restic_0.20.0_linux_amd64.bz2
sudo install -o root -g root -m 755 restic_0.20.0_linux_amd64 /usr/local/bin/restic
rm restic.sha256 restic_0.20.0_linux_amd64
restic version
```

**The settings**, one repository type from the template, each saying what it
needs:

```bash
sudo install -d -m 700 /etc/hopsnop
sudo install -m 600 /srv/hopsnop/deploy/offsite.env.example /etc/hopsnop/offsite.env
sudo nano /etc/hopsnop/offsite.env
```

**For an SFTP storage box**, also a key of its own, root's, which systemd
hands to the unit:

```bash
sudo install -d -m 700 /etc/credstore
sudo ssh-keygen -t ed25519 -N '' -C hopsnop-offsite -f /etc/credstore/hopsnop-offsite-ssh
sudo mv /etc/credstore/hopsnop-offsite-ssh.pub /etc/hopsnop/   # add this one to the box
```

and, as `deploy`, in `~/.ssh/config`:

```
Host hopsnop-offsite
  HostName uNNNNN.your-storagebox.de
  User uNNNNN
  Port 23
  IdentityFile ${CREDENTIALS_DIRECTORY}/hopsnop-offsite-ssh
  IdentitiesOnly yes
```

then `ssh-keyscan -p 23 uNNNNN.your-storagebox.de >> ~/.ssh/known_hosts`, and
compare the fingerprints with those the provider publishes. systemd sets
`CREDENTIALS_DIRECTORY` while the unit runs (`ImportCredential=`). OpenSSH
expands `${…}` in `IdentityFile` since 8.4; Ubuntu 24.04 has 9.6p1, whose
`ssh_config(5)` lists `IdentityFile` under ENVIRONMENT VARIABLES. **Untested by
`deploy/test/run.sh`**, which uses a local folder as the repository.

**restic by hand**, with the unit's settings and never with them in a shell:

```bash
offsite() {
  sudo systemd-run --quiet --pipe --wait --uid=deploy --working-directory=/srv/hopsnop/deploy \
    -p EnvironmentFile=/etc/hopsnop/offsite.env -p 'ImportCredential=hopsnop-offsite-*' "$@"
}
offsite /usr/local/bin/restic init           # once, for a new repository
sudo systemctl start hopsnop-offsite.service && journalctl -u hopsnop-offsite -n 50
offsite /usr/local/bin/restic snapshots
```

**Going live in the privacy notice**, once a first run has worked: sign the
provider's data processing agreement; set `"offsite_copies": true` in
`frontend/content/privacy/facts.json`, fill in `[OFF-SITE STORAGE PROVIDER]` in
`notice.ts`, and change `LAST_UPDATED`. The notice then names the provider and
says the copies go the same way. The tests check both texts, and everything
the off-site promise rests on in `deploy/`; whether the server really is set up
lives in a root-only file outside the repository, so the flag is yours to set.

## Restoring

`restore.sh FOLDER` checks `SHA256SUMS`, restores into an **empty** database
and picture volume, then runs the migrations and starts everything. It
refuses anything else. Tested end to end by `deploy/test/run.sh`.

**On a new server:** the first setup above, `git clone`, and a `.env` with the
**same** `TWO_FACTOR_KEY` and `RATE_LIMIT_SECRET` (the rest may be new). Copy
the backup folder over, then:

```bash
cd /srv/hopsnop/deploy
docker compose build
./restore.sh /srv/hopsnop-backups/2026-11-07T033000Z
```

**From the off-site copy**, on a new server: the same, plus restic and
`/etc/hopsnop/offsite.env` (its password from the password manager) as in
[Setting it up](#setting-it-up), with the `offsite` function there. Then:

```bash
cd /srv/hopsnop/deploy
docker compose build
offsite /usr/local/bin/restic snapshots                                     # which there are
offsite /srv/hopsnop/deploy/offsite.sh fetch latest /srv/hopsnop-backups/offsite   # or a snapshot ID
./restore.sh /srv/hopsnop-backups/offsite/2026-11-07T033000Z
rm -rf /srv/hopsnop-backups/offsite                                         # no backup.sh deletes it
```

`fetch` checks `SHA256SUMS` after restic's own checks. Tested end to end by
`deploy/test/run.sh`, which restores its new stack from the off-site copy.

**Over the data of this server** (going back in time), which destroys what is
there now:

```bash
./backup.sh                                   # what there is now, just in case
docker compose down
docker volume rm hopsnop_postgres_data hopsnop_images
./restore.sh /srv/hopsnop-backups/2026-11-07T033000Z
```

## Failure alerts

`hopsnop-backup`, `hopsnop-purge` and `hopsnop-offsite` each start
`hopsnop-alert@` with their name when they fail (`OnFailure=`). It runs
`alert.sh`, which posts `hopsnop-offsite.service failed on host NAME` to
`HOPSNOP_ALERT_URL`, and nothing else: no log, no data, no setting. The URL is
in `/etc/hopsnop/alert.env`, root's alone, from the template:

```bash
sudo install -m 600 /srv/hopsnop/deploy/alert.env.example /etc/hopsnop/alert.env
sudo nano /etc/hopsnop/alert.env
sudo systemctl start hopsnop-alert@test.service && journalctl -u 'hopsnop-alert@*' -n 5
```

Without it nothing is sent, and a failure is only in `systemctl --failed` and
the journal. Any URL that takes a POST will do; [healthchecks.io](https://healthchecks.io)
is one: a check's ping URL with `/fail` at the end. The URL is a secret of its
own, never printed, and the unit runs as a throwaway user (`DynamicUser=`) that
can't read the backups, `.env` or `offsite.env`. `deploy/test/run.sh` runs `alert.sh` against a
listener on the machine; the units are checked as text
(`backend/tests/test_deploy_units.py`), not run.

## Retention purge

`hopsnop-purge.timer` runs the [retention purge](../backend/README.md#retention)
at 15 minutes past every hour, and it **removes**: expired stories, ended
sessions, spent links, finished rate-limit counters, records of queued emails,
login challenges, two-factor setups never confirmed, pictures no row names, and
accounts never verified (`journalctl -u hopsnop-purge` lists what went). It runs
in the API's image with the API's `.env`, so `TWO_FACTOR_KEY`,
`RATE_LIMIT_SECRET`, `RATE_LIMIT_WINDOW_MINUTES` and the rest are the same.

How it is set up, in `compose.yml`, service `purge`:

- the command is
  `["python", "-m", "app.purge", "--execute", "--database", "hopsnop", "--host", "postgres:5432", "--images", "/data/media"]`.
  The three values name this stack's database, server and folder of pictures;
  anything else and it refuses (exit `2`), so the command can't purge another
  database by mistake;
- the pictures are mounted writable for it, to remove the files of what it
  removes;
- `PURGE_UNVERIFIED_ACCOUNTS: "true"`, set there and not in `.env`, so every
  server keeps the same: an account whose address was never verified is removed
  once it is `UNVERIFIED_ACCOUNT_RETENTION_DAYS` (7) old. It relies on
  verification emails arriving, which the first setup checks by registering.

The periods are the defaults in `backend/app/core/config.py`, shown in
`.env.example`. A first run on a server that has been up for a while may remove
a lot at once; `docker compose run --rm --no-deps purge python -m app.purge`
is a dry run that only counts, to look first. Removal is final: what went is
in the backups until they are deleted ([Backups](#backups)).

## Upkeep

- **Base images** are pinned by version and digest in the Dockerfiles and in
  `compose.yml`. Move to a newer version once it has been out for 14 days, as
  for every other dependency, and deploy.
- **Caddy is 2.11.9** (released 2026-11-05, image pushed 2026-11-13). It
  carries 2.11.8's fixes for
  [GHSA-f278-mgc7-46j3](https://github.com/advisories/GHSA-f278-mgc7-46j3),
  [GHSA-jf74-f69g-hcj9](https://github.com/advisories/GHSA-jf74-f69g-hcj9),
  [GHSA-69hv-5jfc-mvmv](https://github.com/advisories/GHSA-69hv-5jfc-mvmv),
  [GHSA-25cw-38mq-q7m6](https://github.com/advisories/GHSA-25cw-38mq-q7m6) and
  [GHSA-r766-rf9f-588h](https://github.com/advisories/GHSA-r766-rf9f-588h), and
  its own for FastCGI, for merged `client_auth` policies and in go-jose. None
  applied here: this Caddyfile uses only `reverse_proxy`, `redir`, `header` and
  `respond`, no FastCGI and no client certificates, and the data directory is
  `/data`. Its breaking changes are about those same features.
- **restic** is a release binary, not a package: `apt` doesn't update it. Move
  to a newer release once it has been out for 14 days, with the checksum from
  its `SHA256SUMS` ([Setting it up](#setting-it-up)), in `deploy/test/run.sh`
  as well.
- **Changing `POSTGRES_PASSWORD`** later takes `docker compose exec postgres
  psql -U hopsnop -c "ALTER USER hopsnop PASSWORD '…'"` as well: the variable is
  only read when the database is first created.
- **Disk**: `docker system df`; old build cache goes with
  `docker builder prune --filter until=720h`.
