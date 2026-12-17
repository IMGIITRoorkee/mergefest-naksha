const MARKER = '<!-- naksha:check-osm -->';
const TITLE = 'OpenStreetMap changes to review';

interface Issue {
  number: number;
  body: string | null;
  state: 'open' | 'closed';
  pull_request?: unknown;
  user: { login: string };
}

// Called only after a complete report. Look through closed issues as well so
// the next finding reopens the same thread, even if the title was edited.
export async function syncIssue(
  { report, findings }: { report: string; findings: string[] },
  repo: string | undefined, token: string | undefined, request = fetch,
) {
  if (!repo || !token) throw new Error('Missing GitHub repository or token');
  const url = `https://api.github.com/repos/${repo}/issues`;
  async function api(path: string, method = 'GET', data?: object) {
    const response = await request(url + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`GitHub issues request failed (HTTP ${response.status})`);
    return response;
  }

  const body = `${MARKER}\n${report}`;
  const state = findings.length ? 'open' : 'closed';
  for (let page = 1; ; page++) {
    const response = await api(`?state=all&per_page=100&page=${page}`);
    const issues: Issue[] = await response.json();
    const issue = issues.find(i => !i.pull_request && i.user.login === 'github-actions[bot]' && i.body?.startsWith(MARKER));
    if (issue) {
      if (issue.state !== state || (state === 'open' && issue.body !== body)) {
        await api('/' + issue.number, 'PATCH', { body, state });
      }
      return;
    }
    if (issues.length < 100) break;
  }
  if (state === 'open') await api('', 'POST', { title: TITLE, body });
}
