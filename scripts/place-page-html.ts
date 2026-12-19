export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]!);
}

export function retiredPageHtml(target: string | {reason:string}, base: string, escape=escapeHtml): string {
  const description=typeof target==='string'?'This place has moved to its replacement on the campus map.':target.reason;
  const body=typeof target==='string'
    ? `<meta http-equiv="refresh" content="0;url=${escape(base)}place/${escape(target)}/"><a href="${escape(base)}place/${escape(target)}/">This place moved</a>`
    : `<h1>Place removed</h1><p>${escape(target.reason)}</p><a href="${escape(base)}">Return to the map</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Place unavailable | Naksha</title><meta name="description" content="${escape(description)}"><meta name="robots" content="noindex,follow"></head><body>${body}</body></html>`;
}
