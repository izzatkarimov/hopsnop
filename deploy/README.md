# Deploying Hopsnop

One Ubuntu 24.04 server with Docker Compose. Run everything on the server as `deploy` unless it says otherwise.

## First setup

DNS: A records for `@`, `www` and `api` pointing at the server, and a CAA record `0 issue "letsencrypt.org"` on `@`. Leave the Resend records alone. Add AAAA records only if `curl -6 https://hopsnop.com` works from elsewhere. Check them from your own computer with `dig +short hopsnop.com api.hopsnop.com www.hopsnop.com`.

```bash
# As root. Without a root SSH key, run ssh-copy-id deploy@SERVER from your computer.
apt update && apt full-upgrade -y
timedatectl set-timezone UTC
adduser deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
# As deploy, from a second open session, before turning off passwords and root logins
sudo tee /etc/ssh/sshd_config.d/10-hopsnop.conf << 'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
sudo sshd -t && sudo systemctl restart ssh
# Docker's published ports bypass ufw, so only Caddy may have ports: in compose.yml
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw enable
# Daily security updates, rebooting at 04:30 UTC when needed (answer Yes)
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
sudo tee /etc/apt/apt.conf.d/52hopsnop << 'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF
# Docker from Docker's own repository. Log out and in again afterwards.
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" |
  sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
# The docker group is as good as root, so keep it to deploy
sudo usermod -aG docker deploy
# Keep a copy of .env in a password manager. Never change TWO_FACTOR_KEY once 2FA is in use.
sudo install -d -o deploy -g deploy -m 755 /srv/hopsnop
sudo install -d -o deploy -g deploy -m 700 /srv/hopsnop-backups
git clone https://github.com/izzatkarimov/hopsnop.git /srv/hopsnop
cd /srv/hopsnop/deploy
cp .env.example .env && chmod 600 .env
nano .env
# Register on the site and check that the email arrives before installing the timers
./deploy.sh --no-pull
docker compose ps
sudo cp systemd/hopsnop-* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now hopsnop-purge.timer hopsnop-backup.timer hopsnop-offsite.timer
systemctl list-timers 'hopsnop-*'
sudo systemctl start hopsnop-purge.service && journalctl -u hopsnop-purge -n 30
```

## Deploying and rolling back

`deploy.sh` backs up, pulls main, builds, runs the migrations and only then replaces the containers. A migration must also work with the previous release, which keeps serving while it runs.

To roll back, find the last good commit with `git log --oneline`. If the bad release added migrations, undo them first with the current image, where REVISION is the newest file in `git show GOOD:backend/alembic/versions`. If that would lose data, restore the backup taken before the deploy instead.

```bash
cd /srv/hopsnop/deploy && ./deploy.sh
# Rolling back
docker compose run --rm migrate alembic downgrade REVISION
git checkout GOOD && ./deploy.sh --no-pull
git checkout main && ./deploy.sh
# Logs. There are no access logs on purpose.
docker compose logs --tail 100 api
journalctl -u hopsnop-purge -u hopsnop-backup -u hopsnop-offsite --since today
systemctl --failed
```

Upkeep: changing `POSTGRES_PASSWORD` later also needs `docker compose exec postgres psql -U hopsnop -c "ALTER USER hopsnop PASSWORD '…'"`. Check the disk with `docker system df` and clear old build cache with `docker builder prune --filter until=720h`. Base images and restic are pinned. Move to a newer version once it has been out 14 days, and update restic's checksum in `test/run.sh` too.

## Timers

`hopsnop-purge` runs at :15 every hour and removes expired data for real. `hopsnop-backup` runs at 03:30 UTC and `hopsnop-offsite` at 03:45 UTC. They share a lock with `deploy.sh`, and each one sends an alert when it fails. The privacy notice states these periods in `frontend/content/privacy/facts.json`, so change both together. To see what the purge would remove without removing it, run `docker compose run --rm --no-deps purge python -m app.purge`.

## Backups and restoring

`backup.sh` writes `/srv/hopsnop-backups/<UTC time>/` nightly and before each deploy, and deletes copies before they are 7 days old. `deploy/.env` is not in it. `restore.sh` refuses a database or picture volume that isn't empty. On a new server, do the first setup with the same `TWO_FACTOR_KEY` and `RATE_LIMIT_SECRET` and copy the backup folder over first.

```bash
# On a new server
cd /srv/hopsnop/deploy
docker compose build
./restore.sh /srv/hopsnop-backups/2026-11-07T033000Z
# Over this server's data, which deletes what is there now
./backup.sh
docker compose down
docker volume rm hopsnop_postgres_data hopsnop_images
./restore.sh /srv/hopsnop-backups/2026-11-07T033000Z
# From the off-site copy, once restic, offsite.env and the offsite function below are set up
offsite /usr/local/bin/restic snapshots
offsite /srv/hopsnop/deploy/offsite.sh fetch latest /srv/hopsnop-backups/offsite
./restore.sh /srv/hopsnop-backups/offsite/2026-11-07T033000Z
rm -rf /srv/hopsnop-backups/offsite
```

## Off-site copy and alerts

`offsite.sh` uploads the backups, encrypted with restic, to another provider. It does nothing until `/etc/hopsnop/offsite.env` exists. Keep `RESTIC_PASSWORD` in the password manager, as nothing else can read the copies. Turn off versioning, object lock and snapshots at the provider, or deleted copies outlive the 7 days. For an SFTP storage box, add this to `~/.ssh/config`:

```
Host hopsnop-offsite
  HostName uNNNNN.your-storagebox.de
  User uNNNNN
  Port 23
  IdentityFile ${CREDENTIALS_DIRECTORY}/hopsnop-offsite-ssh
  IdentitiesOnly yes
```

```bash
# Install restic from the release, never with restic self-update
cd /tmp
curl -fsSLO https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_linux_amd64.bz2
echo "0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7  restic_0.20.0_linux_amd64.bz2" > restic.sha256
sha256sum --check restic.sha256 && bunzip2 restic_0.20.0_linux_amd64.bz2
sudo install -o root -g root -m 755 restic_0.20.0_linux_amd64 /usr/local/bin/restic
rm restic.sha256 restic_0.20.0_linux_amd64
restic version
# Fill in one repository type
sudo install -d -m 700 /etc/hopsnop
sudo install -m 600 /srv/hopsnop/deploy/offsite.env.example /etc/hopsnop/offsite.env
sudo nano /etc/hopsnop/offsite.env
# Storage box only: put the .pub file on the box and compare the fingerprints with the provider's
sudo install -d -m 700 /etc/credstore
sudo ssh-keygen -t ed25519 -N '' -C hopsnop-offsite -f /etc/credstore/hopsnop-offsite-ssh
sudo mv /etc/credstore/hopsnop-offsite-ssh.pub /etc/hopsnop/
ssh-keyscan -p 23 uNNNNN.your-storagebox.de >> ~/.ssh/known_hosts
# Runs a command with the unit's settings
offsite() {
  sudo systemd-run --quiet --pipe --wait --uid=deploy --working-directory=/srv/hopsnop/deploy \
    -p EnvironmentFile=/etc/hopsnop/offsite.env -p 'ImportCredential=hopsnop-offsite-*' "$@"
}
offsite /usr/local/bin/restic init
sudo systemctl start hopsnop-offsite.service && journalctl -u hopsnop-offsite -n 50
offsite /usr/local/bin/restic snapshots
# Alerts: a healthchecks.io ping URL ending in /fail works
sudo install -m 600 /srv/hopsnop/deploy/alert.env.example /etc/hopsnop/alert.env
sudo nano /etc/hopsnop/alert.env
sudo systemctl start hopsnop-alert@test.service && journalctl -u 'hopsnop-alert@*' -n 5
```

Once the copy works, set `"offsite_copies": true` in `facts.json`, fill in the provider and `LAST_UPDATED` in `frontend/content/privacy/notice.ts`, and deploy. A failed timer posts "UNIT failed on host NAME" to the URL in `/etc/hopsnop/alert.env`.
