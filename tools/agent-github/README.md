# Agent GitHub identity

These scripts make `gh` and `git` act as the `dgc-agent` GitHub App inside an
agent session, so pull requests, reviews and comments show up as
`dgc-agent[bot]` instead of the owner.

| Script | What it does |
|---|---|
| `gh-app-token` | Signs a JWT with the app's private key and prints an installation token, cached until 10 minutes before it expires. |
| `gh` | Runs the real `gh` with that token when `AGENT_GITHUB_APP` is set, and plain `gh` otherwise. |
| `git-credential-agent` | A Git credential helper that answers for `github.com` with that token. |
| `relay` | Makes one call as the bot through the repository's agent-github workflow, for sessions that can't hold the token. |

## Installing on a machine

1. Put the app's private key at `~/.config/agent-github/dgc-agent.pem` (mode
   600), or point `AGENT_GITHUB_KEY` at it. Never commit it.
2. Link the scripts into `~/.local/bin`, ahead of the real `gh` on `PATH`:

   ```sh
   mkdir -p "$HOME/.local/bin"
   for f in gh gh-app-token git-credential-agent; do
     ln -sfn "$PWD/tools/agent-github/$f" "$HOME/.local/bin/$f"
   done
   ```

3. Set `AGENT_GITHUB_APP=dgc-agent` in the agent's settings (`env` in Claude
   Code's `settings.json`, and the same in Codex). For agent pushes, give
   the agent its own Git config with a helper chain that starts empty, so an
   inherited helper (such as the macOS keychain) can't answer first with the
   owner's credentials:

   ```sh
   mkdir -p "$HOME/.config/agent-github"
   git config --file "$HOME/.config/agent-github/gitconfig" --add credential.https://github.com.helper ""
   git config --file "$HOME/.config/agent-github/gitconfig" --add credential.https://github.com.helper "$HOME/.local/bin/git-credential-agent"
   ```

   and include it only in agent sessions, by adding to the agent's `env`:
   `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=include.path`,
   `GIT_CONFIG_VALUE_0=~/.config/agent-github/gitconfig`.

They need `bash`, `curl`, `jq` and `openssl`, and run on macOS and Linux.

## Claude Code cloud sessions

A cloud session's network proxy authenticates GitHub requests with the
owner's connected GitHub account and replaces any token a command sends, so
these scripts can't make a cloud session act as the bot. A cloud session uses
`relay` instead, which dispatches the repository's
[agent-github workflow](../../actions/agent-github/README.md) so the call runs
on GitHub as the bot. It gets the guides and skills from
[`tools/cloud-setup.sh`](../cloud-setup.sh).

The bot identity is for Daniel's own repositories only. `relay` refuses a
repository that `DanielGarcia-Carrillo` doesn't own (`AGENT_GITHUB_OWNER`
overrides the account), and a cloud session writes to any other repository,
such as an upstream project, as Daniel with plain `gh`.
