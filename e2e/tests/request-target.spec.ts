import net from "node:net";
import { expect, test } from "./fixtures";

/**
 * Sends one request exactly as written, as scanners on the internet do, and gives back the response's status
 * line and body. A browser or Playwright's request client would tidy the request's target up first.
 */
function rawRequest(baseURL: string, requestLine: string): Promise<{ status: string; body: string }> {
  const { hostname, port } = new URL(baseURL);
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(port), hostname, () => {
      socket.write(`${requestLine}\r\nHost: ${hostname}:${port}\r\nConnection: close\r\n\r\n`);
    });
    let response = "";
    socket.setEncoding("latin1");
    socket.on("data", (chunk) => (response += chunk));
    socket.on("error", reject);
    socket.on("close", () => {
      const [head = "", body = ""] = response.split("\r\n\r\n");
      resolve({ status: head.split("\r\n")[0] ?? "", body });
    });
  });
}

// Express hands these request targets to Node's deprecated url.parse(), which logged a DEP0169 warning on the
// server; the server now reads them with the standard URL parser before Express sees them.
test.describe("requests with an unusual target", () => {
  test("a full URL, as a proxy is sent, is answered as its path", async ({ baseURL }) => {
    const byPath = await rawRequest(baseURL!, "GET /api/me HTTP/1.1");
    const byUrl = await rawRequest(baseURL!, `GET http://example.com/api/me HTTP/1.1`);
    expect(byUrl.status).toBe(byPath.status);
    expect(byUrl.body).toBe(byPath.body);
  });

  test("OPTIONS * and a path with a # in it get an answer", async ({ baseURL }) => {
    expect((await rawRequest(baseURL!, "OPTIONS * HTTP/1.1")).status).toMatch(/^HTTP\/1\.1 \d{3} /);
    const withHash = await rawRequest(baseURL!, "GET /api/me#part HTTP/1.1");
    expect(withHash.status).toBe((await rawRequest(baseURL!, "GET /api/me HTTP/1.1")).status);
  });
});
