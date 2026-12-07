/** Publishing from the browser: commit several files to the repo in ONE commit via the Git Data API. */
export interface GitHubTarget { repo: string; branch: string; token: string; }
export interface FileChange { path: string; content: string | null; } // null = delete

const GH_KEY = "atlas.admin.github";

export function loadGitHub(): GitHubTarget {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(GH_KEY) ?? "{}"); } catch { return {}; } })();
  // Default from the Pages URL: <owner>.github.io/<repo>/
  const owner = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "";
  const repo = import.meta.env.BASE_URL.replace(/\//g, "");
  return { repo: owner && repo ? `${owner}/${repo}` : "", branch: "main", token: "", ...saved };
}
export const saveGitHub = (t: GitHubTarget) => localStorage.setItem(GH_KEY, JSON.stringify(t));

export async function commitFiles(changes: FileChange[], message: string, gh: GitHubTarget): Promise<string> {
  if (!gh.repo || !gh.token) throw new Error("Set the repository and a GitHub token in Publishing settings first.");
  if (!changes.length) throw new Error("Nothing to publish.");
  const api = async (path: string, init?: RequestInit) => {
    const res = await fetch(`https://api.github.com/repos/${gh.repo}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Authorization: `Bearer ${gh.token}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${body.message ?? res.statusText}`);
    return body;
  };
  const ref = await api(`/git/ref/heads/${encodeURIComponent(gh.branch)}`);
  const parent = ref.object.sha as string;
  const base = await api(`/git/commits/${parent}`);
  const tree = await api(`/git/trees`, {
    method: "POST",
    body: JSON.stringify({
      base_tree: base.tree.sha,
      tree: changes.map((c) => c.content == null
        ? { path: c.path, mode: "100644", type: "blob", sha: null }
        : { path: c.path, mode: "100644", type: "blob", content: c.content }),
    }),
  });
  const commit = await api(`/git/commits`, { method: "POST", body: JSON.stringify({ message, tree: tree.sha, parents: [parent] }) });
  await api(`/git/refs/heads/${encodeURIComponent(gh.branch)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha }) });
  return commit.html_url as string;
}
