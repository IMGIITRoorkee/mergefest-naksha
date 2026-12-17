export interface PreviewDirectory { number: number; path: string }
export interface PullRequestRecord { number: number; state: string; merged_at: string | null }

/** Select only exact pr-N root directories whose PR is known to be closed/merged. */
export function stalePreviewNumbers(
  directories: PreviewDirectory[],
  pullRequests: PullRequestRecord[],
): number[] {
  const states = new Map(pullRequests.map(pr => [pr.number, pr]));
  return directories
    .filter(dir => Number.isSafeInteger(dir.number) && dir.number > 0 && dir.path === `pr-${dir.number}`)
    .filter(dir => {
      const pr = states.get(dir.number);
      return Boolean(pr && (pr.state === 'closed' || pr.merged_at !== null));
    })
    .map(dir => dir.number);
}
