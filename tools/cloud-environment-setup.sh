#!/bin/bash
# Paste this whole file as every Claude Code cloud environment's setup script.
# It installs the shared agent setup from claude-improvements (guides, skills,
# agent-github-relay and the cloud GitHub rules), cloning the public repository
# when the session has no checkout of it. It never stops a session from starting.
d=claude-improvements
if [[ ! -x "${d}/tools/cloud-setup.sh" ]]; then
  d="${HOME}/.agents/claude-improvements"
  if [[ ! -d "${d}" ]]; then
    git clone -q --depth 1 https://github.com/DanielGarcia-Carrillo/claude-improvements "${d}" || true
  fi
fi
if [[ -x "${d}/tools/cloud-setup.sh" ]]; then
  "${d}/tools/cloud-setup.sh" || true
fi
