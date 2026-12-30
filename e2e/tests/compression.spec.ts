import { expect, test } from "./fixtures";

// Responses are compressed for browsers that accept it (Specs/hosting.md, "Compression"), and read the same.
test("the notes are sent compressed, with brotli or gzip, whichever the browser accepts", async ({ page }) => {
  const plain = await page.request.get("/api/notes", { headers: { "Accept-Encoding": "identity" } });
  expect(plain.headers()["content-encoding"]).toBeUndefined();
  const notes = await plain.json();

  for (const encoding of ["br", "gzip"]) {
    const response = await page.request.get("/api/notes", { headers: { "Accept-Encoding": encoding } });
    expect(response.headers()["content-encoding"]).toBe(encoding);
    expect(await response.json()).toEqual(notes);
  }
});

test("the website's own files are sent compressed too", async ({ page }) => {
  // The app's script, named in the page (which itself is too small to be worth compressing).
  const html = await (await page.request.get("/")).text();
  const script = /<script[^>]+src="([^"]+\.js)"/.exec(html)?.[1];
  expect(script).toBeDefined();
  const response = await page.request.get(script!, { headers: { "Accept-Encoding": "gzip" } });
  expect(response.headers()["content-encoding"]).toBe("gzip");
  expect(response.headers()["content-type"]).toContain("javascript");
});
