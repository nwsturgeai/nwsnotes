import type { IncomingMessage, ServerResponse } from "node:http";

/** A request target Express reads itself: a path and query with nothing it would hand to Node's url.parse(). */
const ORIGIN_FORM = /^\/[^\s#\u00a0\ufeff]*$/;

/**
 * The request's target as a path and query ("/notes?x=1"), read with the WHATWG URL parser; undefined when it
 * can't be read. Express reads an ordinary path itself, but hands anything else to Node's deprecated url.parse(),
 * which logs a DEP0169 warning: the full URL a proxy is sent ("http://example.com/"), "*" from "OPTIONS *", or
 * a path with a "#" in it. Scanners on the internet send these to the server every day.
 */
export function originForm(target: string | undefined): string | undefined {
  if (target === undefined) return "/";
  if (ORIGIN_FORM.test(target)) return target;
  try {
    const url = new URL(target, "http://localhost");
    return url.pathname + url.search;
  } catch {
    return undefined;
  }
}

/** The request handler for a server, with each request's target put in the form Express reads itself. */
export function withOriginForm(app: (req: IncomingMessage, res: ServerResponse) => void) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const target = originForm(req.url);
    if (target === undefined) {
      res.writeHead(400, { "Content-Type": "text/plain" }).end("Bad request");
      return;
    }
    req.url = target;
    app(req, res);
  };
}
