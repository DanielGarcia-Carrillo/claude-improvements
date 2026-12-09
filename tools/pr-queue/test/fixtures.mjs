// Synthetic PRs for the tests. Names and numbers are made up.

export const HEAD = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
export const OLD = "0f0e0d0c0b0a09080706050403020100ffeeddcc";

export const cfg = {
  githubLogin: "owner-human",
  refOwners: ["owner-human"],
  reviewBots: ["coderabbitai", "copilot-pull-request-reviewer"],
  priorityLabels: {},
  linearTeams: ["ABC"],
};

export function pr(over = {}) {
  return {
    key: "owner-human/app#1",
    owner: "owner-human",
    repo: "app",
    number: 1,
    url: "https://github.com/owner-human/app/pull/1",
    title: "Do the thing",
    body: "",
    isDraft: false,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-02T00:00:00Z",
    mergeable: "MERGEABLE",
    headSha: HEAD,
    headRef: "feat/thing",
    baseRef: "main",
    author: "agent-bot",
    authorIsBot: true,
    labels: [],
    requested: [],
    opinions: [],
    reviews: [],
    comments: [],
    ci: { status: "success", failing: [] },
    ...over,
  };
}

export const verify = (sha, verdict, label = "verifier-1") => ({ login: "agent-bot", body: `**Verify ${sha.slice(0, 8)}: ${verdict}** · ${label}\n\nBranch …` });
