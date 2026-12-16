# Local proof of the deployment

`run.sh` starts the production stack from `deploy/` on this machine under test names and checks it end to end. It needs Docker, curl, python3, bunzip2, free ports 80 and 443, and internet access once to download restic.

```bash
./deploy/test/run.sh
HOPSNOP_PROOF_KEEP=1 ./deploy/test/run.sh
```

The second form keeps the stacks and the work folder to look at afterwards. A run takes a few minutes and ends with `Proof: 0 failed`. It checks:

- the first deploy: healthy, locked-down containers, migrations before the API, only Caddy on ports 80 and 443, no secrets in any image
- the site through Caddy: headers, redirects, CORS, registering, the emailed link, logging in, a post and an avatar
- the purge, a second deploy, and a deploy whose migration fails
- a backup, the off-site copy with restic, and the failure alerts
- a restore from the off-site copy into a new, empty stack

Email goes to a fake Resend inside the stack and the off-site repository is a local folder, so nothing leaves the machine.
