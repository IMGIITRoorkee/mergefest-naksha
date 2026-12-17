export interface PullRequestState {
  state: string;
  merged: boolean;
  head: { sha: string };
}

/** Returns false for missing, closed/merged, or stale preview builds. */
export function mayDeployPreview(pr: PullRequestState | null, buildSha: string): boolean {
  return Boolean(pr && pr.state === 'open' && !pr.merged && /^[0-9a-f]{40}$/i.test(buildSha) && pr.head.sha === buildSha);
}
