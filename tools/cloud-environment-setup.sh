#!/bin/bash
# Paste this whole file as every Claude Code cloud environment's setup script.
# It installs the shared agent setup from claude-improvements (guides, skills,
# agent-github-relay and the cloud GitHub rules) from the session's checkout of
# it, or from a clone of the public repository when there is none. It never
# stops a session from starting.
d=""
for c in . claude-improvements "${HOME}/.agents/claude-improvements"; do
  if [[ -x "${c}/tools/cloud-setup.sh" && -f "${c}/tools/cloud-claude.md" ]]; then
    d="${c}"
    break
  fi
done
if [[ -z "${d}" ]]; then
  d="${HOME}/.agents/claude-improvements"
  if [[ ! -d "${d}" ]]; then
    git clone -q --depth 1 https://github.com/DanielGarcia-Carrillo/claude-improvements "${d}" || true
  fi
fi
if [[ -x "${d}/tools/cloud-setup.sh" ]]; then
  "${d}/tools/cloud-setup.sh" || true
fi
