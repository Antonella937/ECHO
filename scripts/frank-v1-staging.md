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

## Network boundary

The VPS has an active Tailscale interface. The Runpod worker has not yet been
enrolled. The A10 worker listens on loopback only. Do not publish port 17993
through Runpod HTTP proxy, a public reverse proxy or a public firewall rule.

Use an operator-approved, least-privilege private tunnel from the API runtime
to the worker's loopback listener. Verify tunnel authentication, destination
host identity, access scope, and teardown before sending any real character
context. Do not commit authentication keys or database contents. The API
runtime must be able to reach the local forwarded port in its own network
namespace (a host loopback listener is not automatically a Docker container's
loopback listener). If that is not possible, stop and review the topology; do
not relax the local-only transport validation to work around it.

## Staging configuration

Set values via the staging service's secret/config mechanism, never in GitHub.
Enable the trial only after each service is verified from the API runtime.

```dotenv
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
