# Context Gateway on containerd

The `deploy` workflow runs the image on a host with containerd, through a self-hosted GitHub Actions runner on that
host. It starts only by hand: Actions, deploy, Run workflow, then enter the image version (`latest` by default).

Each run:

1. Writes the environment file `/etc/contextgw/contextgw.env` (mode 600) on the host.
2. Pulls `ghcr.io/context2/contextgw:<version>`, signed in with the run's `GITHUB_TOKEN`, so a private package works. If the running container already uses that image, it is left running.
   Otherwise the old container is stopped and replaced. A stopped container is started again.
3. Waits for `/cx/v1/health`, then runs `cx token me --group admins --ttl 315360000` in the container.
4. Sends the token to Google Chat. It is valid for ten years, since the gateway requires an expiry. Revoke it on the
   console's Settings page.

## Host

- A self-hosted runner, with the label `self-hosted`.
- containerd with `ctr`, and `curl`.
- The runner's user has passwordless `sudo`.
- The container uses the host network: the gateway listens on port 8080, and Valkey, NATS and OPA on `127.0.0.1`
  ports 6379, 4222 and 8181. Those ports must be free.
- Logs go to `/var/log/contextgw.log`.

## Repository secrets

| Secret | Value |
|---|---|
| `DB_DSN` | PostgreSQL connection string |
| `QDRANT_URL` | Qdrant URL |
| `QDRANT_API_KEY` | Qdrant API key, optional |
| `BLOB_URL`, `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY` | The bucket that keeps `/data`, optional |
| `GOOGLE_CHAT_WEBHOOK` | Incoming webhook URL of the Google Chat space |

Without `BLOB_*`, `/data` lives in the container and is lost when the image is updated.
