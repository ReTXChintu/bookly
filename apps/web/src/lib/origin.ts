/**
 * The address the browser or phone used to reach this server, e.g. https://book-ly.duckdns.org:50006.
 * Not request.url: behind server.mjs that names Next's own listener (https://localhost:<port>).
 * server.mjs sets x-forwarded-proto itself and drops any value a client sent.
 */
export function publicOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** An absolute redirect target on this server, for route handlers. */
export function here(request: Request, path: string): URL {
  return new URL(path, publicOrigin(request));
}
