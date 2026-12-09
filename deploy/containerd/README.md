# Context Gateway on containerd

The `deploy` workflow runs the image on a host with containerd, over SSH. It starts only by hand: Actions, deploy, Run
workflow, then enter the image version (`latest` by default).

Each run:

1. Writes the environment file `/etc/contextgw/contextgw.env` (mode 600) on the host.
2. Pulls `ghcr.io/context2/contextgw:<version>`. If the running container already uses that image, it is left running.
   Otherwise the old container is stopped and replaced. A stopped container is started again.
3. Waits for `/cx/v1/health`, then runs `cx token me --group admins` in the container.
4. Sends the token, valid for one hour, to Google Chat.

## Host

- containerd with `ctr`, and `curl`.
- An SSH user with passwordless `sudo`.
- The container uses the host network: the gateway listens on port 8080, and Valkey, NATS and OPA on `127.0.0.1`
  ports 6379, 4222 and 8181. Those ports must be free.
- Logs go to `/var/log/contextgw.log`.

## Repository secrets

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | Host name or address |
| `DEPLOY_USER` | SSH user |
| `DEPLOY_PORT` | SSH port, optional (`22`) |
| `DEPLOY_SSH_KEY` | Private key of the SSH user |
| `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -p <port> <host>` |
| `DB_DSN` | PostgreSQL connection string |
| `QDRANT_URL` | Qdrant URL |
| `QDRANT_API_KEY` | Qdrant API key, optional |
| `BLOB_URL`, `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY` | The bucket that keeps `/data`, optional |
| `GOOGLE_CHAT_WEBHOOK` | Incoming webhook URL of the Google Chat space |

Without `BLOB_*`, `/data` lives in the container and is lost when the image is updated.
