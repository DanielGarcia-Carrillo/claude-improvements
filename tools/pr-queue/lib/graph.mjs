// Builds the work graph: issues, open PRs and agent sessions, with the edges between them.
// Pure, so it can be tested with synthetic data.

const shortId = (id) => String(id).replace(/^local_/, "").slice(0, 8);

export function stackEdges(prs) {
  // Repository names are case-insensitive; branch names are not.
  const repoKey = (p) => `${p.owner}/${p.repo}`.toLowerCase();
  const byHead = new Map(prs.filter((p) => !p.crossRepo).map((p) => [`${repoKey(p)}:${p.headRef}`, p]));
  const edges = [];
  for (const p of prs) {
    const parent = byHead.get(`${repoKey(p)}:${p.baseRef}`);
    if (parent && parent.key !== p.key) edges.push({ from: parent.key, to: p.key, kind: "stack" });
  }
  return edges;
}

// prs: classified rows with .links (issue ids) and .prRefs (keys of other open PRs) and
// .verifierLabels. issues: Map id -> issue. sessions: { desktop: Map, codex: Map, subs: [] }.
export function buildGraph({ prs, issues, sessions }) {
  const nodes = new Map();
  const edges = new Map();
  const addEdge = (from, to, kind) => {
    if (from === to || !nodes.has(from) || !nodes.has(to)) return;
    const k = `${from}|${to}|${kind}`;
    if (!edges.has(k)) edges.set(k, { from, to, kind });
  };
  const issueNode = (id) => {
    const i = issues.get(id);
    const nid = `issue:${id}`;
    if (!nodes.has(nid))
      nodes.set(nid, {
        id: nid,
        type: "issue",
        label: i?.kind === "github" ? id.replace(/^[^/]+\//, "") : id,
        title: i?.title || null,
        url: i?.url || null,
        priority: i?.priority ?? null,
        state: i?.state || null,
      });
    return nid;
  };

  for (const p of prs)
    nodes.set(`pr:${p.key}`, {
      id: `pr:${p.key}`,
      type: "pr",
      label: `${p.repo}#${p.number}`,
      title: p.title,
      url: p.url,
      bucket: p.bucket,
      rank: p.rank,
      isDraft: p.isDraft,
      own: p.own,
    });

  // Issues linked from PRs, plus their parents, children and related issues that we know about.
  const linked = new Set();
  for (const p of prs) for (const id of p.links || []) linked.add(id);
  for (const id of linked) issueNode(id);
  for (const id of linked) {
    const i = issues.get(id);
    if (!i) continue;
    for (const other of [i.parent, ...(i.children || []), ...(i.relations || []).map((r) => r.id)])
      if (other && issues.has(other)) issueNode(other);
  }
  for (const p of prs) for (const id of p.links || []) addEdge(`issue:${id}`, `pr:${p.key}`, "links");
  for (const [id, i] of issues) {
    if (!nodes.has(`issue:${id}`)) continue;
    if (i.parent) addEdge(`issue:${i.parent}`, `issue:${id}`, "parent");
    for (const c of i.children || []) addEdge(`issue:${id}`, `issue:${c}`, "parent");
    for (const r of i.relations || []) addEdge(`issue:${id}`, `issue:${r.id}`, r.type === "blocks" ? "blocks" : "related");
  }

  const stacks = stackEdges(prs);
  for (const e of stacks) addEdge(`pr:${e.from}`, `pr:${e.to}`, "stack");
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const stacked = new Set(stacks.map((e) => pairKey(e.from, e.to)));
  for (const p of prs)
    for (const ref of p.prRefs || []) if (!stacked.has(pairKey(p.key, ref))) addEdge(`pr:${p.key}`, `pr:${ref}`, "refs");

  // Sessions: Claude desktop records, pr-watch subscribers (Codex threads among them) and
  // verifier labels from Verify verdicts.
  const prByUrl = new Map(prs.map((p) => [p.url.toLowerCase(), p.key]));
  const prKeys = new Set(prs.map((p) => p.key));
  const desktop = sessions?.desktop || new Map();
  const codex = sessions?.codex || new Map();
  const sessionNode = (id) => {
    const nid = `session:${id}`;
    if (nodes.has(nid)) return nid;
    const d = desktop.get(id);
    const c = codex.get(id);
    nodes.set(nid, {
      id: nid,
      type: "session",
      source: d ? "claude" : c ? "codex" : "unknown",
      label: d?.title || c?.name || shortId(id),
      sessionId: id,
      archived: d?.archived ?? false,
      status: d?.status || null,
      needsAction: d?.needsAction || null,
    });
    return nid;
  };
  const touches = [];
  for (const d of desktop.values())
    for (const url of d.prUrls) {
      const key = prByUrl.get(url.toLowerCase());
      if (key) touches.push([d.id, key, "worked"]);
    }
  for (const s of sessions?.subs || []) {
    const key = `${s.owner}/${s.repo}#${s.number}`.toLowerCase();
    if (prKeys.has(key)) touches.push([s.session, key, "watches"]);
  }
  for (const [id, key, kind] of touches) addEdge(sessionNode(id), `pr:${key}`, kind);
  // Ancestors of the sessions shown, so spawn and fork trees stay connected.
  for (const id of [...new Set(touches.map((t) => t[0]))]) {
    let cur = desktop.get(id);
    for (let depth = 0; cur && depth < 6; depth++) {
      const parentId = cur.parent || cur.forkedFrom;
      if (!parentId) break;
      addEdge(sessionNode(parentId), sessionNode(cur.id), cur.parent ? "spawned" : "forked");
      cur = desktop.get(parentId);
    }
  }
  for (const p of prs)
    for (const label of p.verifierLabels || []) {
      const nid = `verifier:${label}`;
      if (!nodes.has(nid)) nodes.set(nid, { id: nid, type: "session", source: "verifier", label, archived: false });
      addEdge(nid, `pr:${p.key}`, "verified");
    }

  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
