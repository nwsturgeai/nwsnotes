import { expect, test } from "./fixtures";

// Each save of the devices goes through a temporary file; two at once used to collide over it, and one of the
// requests failed with "ENOENT: no such file or directory, rename '…/push-subscriptions.json.tmp'".
test("devices subscribing at the same moment are all kept", async ({ page }) => {
  const request = page.request;
  const devices = Array.from({ length: 10 }, (_, i) => `https://push.example.com/at-once-${i}`);
  const responses = await Promise.all(
    devices.map((endpoint) => request.post("/api/push/subscribe", { data: { endpoint, keys: { p256dh: "k", auth: "a" } } })),
  );
  for (const response of responses) expect(response.status(), await response.text()).toBe(200);

  // Some go again while others turn reminders off.
  const more = await Promise.all(
    devices.map((endpoint, i) =>
      i % 2 === 0
        ? request.post("/api/push/unsubscribe", { data: { endpoint } })
        : request.post("/api/push/subscribe", { data: { endpoint, keys: { p256dh: "k", auth: "a" } } }),
    ),
  );
  for (const response of more) expect(response.status(), await response.text()).toBe(200);
  expect(await (await request.post("/api/push/test")).json()).toEqual({ count: 5 });
});
