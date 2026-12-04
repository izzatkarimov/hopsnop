# Local proof of the deployment

`run.sh` runs the production stack of `deploy/` on this machine and checks it:
the same `compose.yml`, `Caddyfile`, images and scripts, under test names.

```bash
./deploy/test/run.sh                       # from the repository root; prints ok/FAIL per check
HOPSNOP_PROOF_KEEP=1 ./deploy/test/run.sh  # keeps the stacks and the work folder to look at
```

It needs Docker, `curl`, `python3`, `bunzip2`, ports 80 and 443 free, and
GitHub, once, for the restic release. A run takes a few minutes and ends with
`Proof: 0 failed`, or with the number that failed.

What differs from production, and why:

| | Production | Here |
| --- | --- | --- |
| Domains | `hopsnop.com`, `www.`, `api.` | `hopsnop.localhost`, `www.`, `api.` |
| Certificates | Let's Encrypt | Caddy's own CA, which it uses for `*.localhost` by itself; `curl` is given its root |
| Secrets | `deploy/.env` | Generated for the run into a temporary folder (mode 600), never printed, deleted at the end |
| Email | Resend | `fake_resend.py` at `api.resend.com` inside the stack (`compose.test.yml`), so the verification link really is emailed and nothing leaves the machine |
| Compose projects | `hopsnop` | `hopsnop-localtest`, then `hopsnop-restoretest` for the restore, each with its own volumes, removed at the end |
| restic | The linux release binary, by its SHA-256 | The release binary for this machine, by its SHA-256 from the same signed `SHA256SUMS`. Not restic's image: through Docker Desktop's file sharing on macOS, its reads of the backups fail with an I/O error |
| Off-site repository | B2, S3 or SFTP, in `/etc/hopsnop/offsite.env` | A folder in the temporary folder, with a password generated for the run: nothing leaves the machine, and nothing provider-specific (deletes at B2, the SSH key) is tested |
| Alerts | `HOPSNOP_ALERT_URL` | A listener on 127.0.0.1 that records what it is sent |

What it checks, in order:

1. **First deploy** with `deploy.sh --no-pull`: every container healthy, not
   root, read-only, no capabilities, `no-new-privileges`; migrations done
   before the API started; only Caddy publishing ports, TCP 80 and 443;
   PostgreSQL unreachable from the host, from Caddy and from the frontend; the
   frontend with no way out; no sharp or libvips file in the frontend image;
   no `.env` file and no secret in any image layer.
2. **End to end** (`e2e.sh`), through Caddy: the pages' headers and CSP nonce,
   the `www` and `http://` redirects, the API's headers and CORS; register,
   the emailed link, verify, log in (the `__Host-` cookie), a post, an avatar;
   a write from another origin refused; forged `X-Forwarded-For` ignored, and
   another client counted by its own address.
3. **The purge**, as the timer runs it, removing for real on the test stack: an
   account never verified for 8 days and a picture no row names go, every
   verified account stays.
4. **A second deploy**: backed up first, with the API paused and resumed; and
   **a deploy whose migration fails** (`compose.failing-migration.yml`): it
   stops there and the old API keeps serving.
5. **A backup** (and that folders go by the date in their name, before they
   are 7 days old, while other names stay).
6. **The off-site copy**: not configured, it succeeds and restic never runs.
   Into a local repository with a snapshot dated 6 days ago and one dated 5:
   the old one forgotten and pruned (none of its blobs left, nothing unused in
   any pack), the other kept, every finished backup uploaded once, dated by its
   name, an unfinished one skipped, every pack read and verified; a second run
   uploads nothing; a wrong password and a missing repository fail and leave
   the local backups as they were; `fetch` brings the latest back byte for byte.
7. **Alerts** (`alert.sh`): with no URL nothing is sent; with one, a single
   POST saying which unit failed on which host, with no secret in it and the URL
   never printed; a bad unit name refused; an error from the endpoint fails.
8. **A restore from the off-site copy** into a new, empty stack: the same rows
   in every table, the same pictures, the same account, post and avatar; and a
   second restore refused.
