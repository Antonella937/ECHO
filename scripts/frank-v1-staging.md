# Frank V1 — isolated integration deployment gate

The code on this branch is **not a production provider switch**. Keep the existing
Kindroid/Kyrune routing unchanged until a real owner-scoped preview is verified.

## Verified runtime artifacts

- A10: existing Runpod global volume, exact adapter SHA in
  `scripts/frank-v1-artifact-manifest.json`.
- Memory: existing Qwen3-8B GGUF and Python environment on the VPS.
- E5: existing checksum-pinned ONNX model and original LocalEmbedding lab on the VPS.
- Local workers: `scripts/frank-memory-cpu.py`, `scripts/frank-e5-cpu.py`,
  `scripts/frank-a10-worker.py`.

## Network boundary — SSH, no Tailscale dependency

Use the existing DuckDNS domain and SSH server. Caddy and public HTTPS are
unchanged; do not route model requests through the public web proxy.
The existing Runpod pods have no directly exposed SSH or inference ports.
Instead, initiate a reverse SSH forward from the GPU worker to the VPS,
using a dedicated, revocable key and an operator-provisioned account.
Only the worker's local A10 listener is forwarded to VPS loopback.

Required effective sshd policy for the dedicated account (not the existing
admin account):

```sshconfig
Match User echo-frank-tunnel
    AuthenticationMethods publickey
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    AllowTcpForwarding remote
    PermitListen 127.0.0.1:17993
    GatewayPorts no
    AllowStreamLocalForwarding no
    AllowAgentForwarding no
    X11Forwarding no
    PermitTTY no
    MaxSessions 0
    PermitTunnel no
Match all
```

The operator must create the non-admin account and install only a dedicated
worker public key, validate the effective Match policy with sshd -T -C,
validate the entire config with sshd -t, and reload SSH without disrupting
the existing administrator connection. Do not enable passwords, shell access,
root login or unrestricted forwarding. Do not change the existing SSH keys.

On the worker, with an approved private key and independently verified VPS
host key already installed in a dedicated known_hosts file:

```sh
ssh -NT -o BatchMode=yes -o IdentitiesOnly=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/path/to/verified_known_hosts \
  -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
  -i /path/to/dedicated_worker_key \
  -R 127.0.0.1:17993:127.0.0.1:17993 \
  echo-frank-tunnel@myechoworld.duckdns.org
```

The paths are placeholders, not provisioned credentials. Never commit keys.
Validate the worker's health and exact adapter checksum through the VPS
loopback before sending real context. Test that prohibited forwarding and
shell sessions are rejected. Stop the tunnel and revoke the pilot key when
the test ends.

For a containerized API use the existing private Unix socket pattern
(Kokoro already uses a systemd socket proxy): host socket proxies connect
to 127.0.0.1:17991, :17992, :17993 respectively; mount their dedicated
directory read-only at /run/echo-frank inside the API container.
The socket filenames must be memory.sock, e5.sock, a10.sock. Match permissions
to the verified runtime group, not a guessed UID. The new transport only
accepts fixed local API paths. Do not expose the sockets to unrelated containers.
No socket services or mounts are installed by this document.

## Staging configuration

Set values via the staging service's secret/config mechanism, never in GitHub.
Enable the trial only after each service is verified from the API runtime.

```dotenv
ECHO_MODEL_TRANSPORT=unix
ECHO_FRANK_TRIAL_ENABLED=false
ECHO_MEMORY_TRIAL_ENABLED=false
ECHO_FRANK_TRIAL_OWNER=
ECHO_FRANK_TRIAL_UNIVERSE=
ECHO_FRANK_TRIAL_CHARACTER=
ECHO_FRANK_TRIAL_RECIPIENT=
ECHO_FRANK_COMPLETIONS_URL=http://127.0.0.1:17993/v1/chat/completions
ECHO_FRANK_MODEL=frank-a10
ECHO_E5_EMBEDDINGS_URL=http://127.0.0.1:17992/v1/embeddings
ECHO_E5_MODEL=Xenova/multilingual-e5-small@761b726dd34fb83930e26aab4e9ac3899aa1fa78
ECHO_MEMORY_COMPLETIONS_URL=http://127.0.0.1:17991/v1/chat/completions
ECHO_MEMORY_MODEL=echo-memory-qwen3-8b
```

Use a dedicated synthetic staging universe and pair for the first test. Verify
the API sees the correct authenticated owner, the intended recipient, and only
published audience-authorized memories. Check that private/unapproved entries
are excluded and that a successful preview has `executed:false`, `preview:true`.
Verify no message, post, connection or autonomy changes in persistent state.
Confirm the model reports A10 and the expected checkpoint, and the recall
method is semantic. A keyword fallback is a degraded test, not success of the
semantic path.

Only after these checks pass, consider a dedicated opt-in real character trial.
Never switch engines or silently detach an existing Kindroid link during preview.
Disable flags and stop temporary workers/pods after the trial. Keep the original
model and adapter intact; no training or automatic conversion in this step.
