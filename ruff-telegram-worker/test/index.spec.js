import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index.js";

const owner = 42;
const chat = { id: owner, type: "private" };
const from = { id: owner };
let store, env, calls;

function request(update, { path = "/telegram/path-secret", token = "header-secret", method = "POST", raw } = {}) {
  return new Request(`https://example.invalid${path}`, {
    method,
    headers: token === null ? {} : { "X-Telegram-Bot-Api-Secret-Token": token },
    ...(method === "POST" ? { body: raw ?? JSON.stringify(update) } : {}),
  });
}
const message = (text) => ({ message: { chat, from, text } });
const callback = (data, overrides = {}) => ({ callback_query: {
  id: "callback-id", from, message: { chat, message_id: 7 }, data, ...overrides,
} });
const run = (update, options) => worker.fetch(request(update, options), env);

beforeEach(() => {
  store = new Map();
  calls = [];
  env = {
    BEACON_LEGACY_TEST: true,
    TELEGRAM_WEBHOOK_SECRET: "path-secret",
    TELEGRAM_WEBHOOK_HEADER_SECRET: "header-secret",
    TELEGRAM_BOT_TOKEN: "fake-token",
    TELEGRAM_ALLOWED_CHAT_ID: String(owner),
    RUFF_KV: {
      get: vi.fn(async (key) => Array.isArray(key) ? new Map(key.map(k => [k, store.get(k) ?? null])) : store.get(key) ?? null),
      put: vi.fn(async (key, value) => { store.set(key, value); }),
    },
  };
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push({ method: String(url).split("/").pop(), body: JSON.parse(init.body) });
    return Response.json({ ok: true });
  }));
});
afterEach(() => vi.unstubAllGlobals());

function untouched() {
  expect(env.RUFF_KV.get).not.toHaveBeenCalled();
  expect(env.RUFF_KV.put).not.toHaveBeenCalled();
  expect(calls).toHaveLength(0);
}

describe("Ruff Beacon webhook authorization", () => {
  it.each(["TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_WEBHOOK_HEADER_SECRET", "TELEGRAM_BOT_TOKEN"])("fails closed without %s", async (key) => {
    delete env[key];
    expect((await run(callback("set:fallback"))).status).toBe(503);
    untouched();
  });
  it("rejects invalid owner configuration", async () => {
    env.TELEGRAM_ALLOWED_CHAT_ID = "not-a-number";
    expect((await run(message("/beacon"))).status).toBe(503);
    untouched();
  });
  it("rejects wrong routes and methods", async () => {
    expect((await run(message("/beacon"), { path: "/telegram/wrong" })).status).toBe(404);
    const response = await run(null, { method: "GET" });
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
    untouched();
  });
  it.each([null, "wrong"])("rejects missing or incorrect header (%s)", async (token) => {
    expect((await run(callback("set:fallback"), { token })).status).toBe(403);
    untouched();
  });
  it("rejects malformed JSON and nonobject bodies", async () => {
    expect((await run(null, { raw: "{" })).status).toBe(400);
    expect((await run(null)).status).toBe(400);
    untouched();
  });
  it.each([
    { message: { chat, text: "/reset" } },
    { message: { chat, from: { id: 99 }, text: "/reset" } },
    { message: { chat: { id: owner, type: "group" }, from, text: "/reset" } },
    { callback_query: { data: "reset_counts_confirm" } },
    callback("set:fallback", { from: { id: 99 } }),
    callback("set:fallback", { message: { chat: { id: 99, type: "private" }, message_id: 7 } }),
    callback("set:fallback", { message: { chat } }),
  ])("rejects unauthorized or incomplete update %#", async (update) => {
    expect((await run(update)).status).toBe(403);
    untouched();
  });
  it("ignores unsupported updates", async () => {
    expect((await run({ update_id: 1 })).status).toBe(200);
    untouched();
  });
});

describe("Ruff Beacon commands", () => {
  it("opens the beacon selector", async () => {
    expect((await run(message("/beacon"))).status).toBe(200);
    expect(calls[0].method).toBe("sendMessage");
    expect(calls[0].body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === "city:atlanta")).toBe(true);
  });
  it("navigates the city and venue menus", async () => {
    expect((await run(callback("city:atlanta"))).status).toBe(200);
    expect(calls[0].body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === "venue:atlanta:atleagle")).toBe(true);
    expect((await run(callback("venue:atlanta:atleagle"))).status).toBe(200);
    expect(calls[2].body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === "event:atlanta:atleagle:puptea")).toBe(true);
  });
  it("saves an event and retains compatible legacy keys", async () => {
    expect((await run(callback("event:atlanta:atleagle:puptea"))).status).toBe(200);
    const selection = JSON.parse(store.get("current_selection"));
    expect(selection).toMatchObject({ cityKey: "atlanta", venueKey: "atleagle", eventKey: "puptea" });
    expect(store.get("current_url")).toBe(selection.currentUrl);
    expect(store.get("current_event")).toBe("puptea");
    expect(calls.map(c => c.method)).toEqual(["editMessageText", "answerCallbackQuery"]);
  });
  it("saves fallback without resetting counts", async () => {
    store.set("all_scan_total", "12");
    expect((await run(callback("set:fallback"))).status).toBe(200);
    expect(store.get("current_url")).toBe("https://ruffthe.dog/places/tap/");
    expect(store.get("all_scan_total")).toBe("12");
  });
  it.each(["event:atlanta:atleagle:missing", "event:atlanta:atleagle:puptea:extra", "city:__proto__", "unknown"])("rejects invalid callback %s without writes", async (data) => {
    expect((await run(callback(data))).status).toBe(200);
    expect(env.RUFF_KV.put).not.toHaveBeenCalled();
    expect(env.RUFF_KV.get).not.toHaveBeenCalled();
    expect(calls[0].method).toBe("answerCallbackQuery");
    expect(calls[0].body.text).toContain("Unknown or expired");
  });
  it("reports totals and stats", async () => {
    store.set("all_scan_total", "12"); store.set("session_scan_total", "3");
    expect((await run(message("/count"))).status).toBe(200);
    expect(calls[0].body.text).toContain("All-time: 12");
    expect(calls[0].body.text).toContain("Session: 3");
    expect((await run(message("/stats"))).status).toBe(200);
    expect(calls[1].body.text).toContain("All-time total  : 12");
    expect(calls[1].body.parse_mode).toBe("HTML");
    expect(env.RUFF_KV.put).not.toHaveBeenCalled();
  });
  it("shows version and status without writes", async () => {
    expect((await run(message("/status"))).status).toBe(200);
    expect(calls[0].body.text).toContain("Version: 2.1.0");
    expect(env.RUFF_KV.put).not.toHaveBeenCalled();
  });
  it("prompts and cancels without changing counts, then resets only session keys", async () => {
    store.set("all_scan_total", "12"); store.set("session_scan_total", "3");
    store.set("all_scan_city_atlanta", "10"); store.set("session_scan_city_atlanta", "2");
    expect((await run(message("/reset"))).status).toBe(200);
    expect((await run(callback("reset_counts_cancel"))).status).toBe(200);
    expect(store.get("session_scan_total")).toBe("3");
    expect((await run(callback("reset_counts_confirm"))).status).toBe(200);
    expect(store.get("session_scan_total")).toBe("0");
    expect(store.get("session_scan_city_atlanta")).toBe("0");
    expect(store.get("all_scan_total")).toBe("12");
    expect(store.get("all_scan_city_atlanta")).toBe("10");
    expect(env.RUFF_KV.put.mock.calls.every(([key]) => key.startsWith("session_scan_"))).toBe(true);
  });
  it("returns a controlled error when Telegram fails", async () => {
    globalThis.fetch.mockResolvedValueOnce(Response.json({ ok: false, error_code: 500 }, { status: 500 }));
    expect((await run(message("/count"))).status).toBe(500);
    expect(env.RUFF_KV.put).not.toHaveBeenCalled();
  });
});

describe("v1.2 shortcuts and stats", () => {
  it("adds and removes a favorite without touching scan counts", async () => {
    store.set("all_scan_total", "50");
    await run(callback("event:atlanta:atleagle:puptea"));
    await run(message("/favorite"));
    await run(message("/favorite"));
    expect(JSON.parse(store.get("beacon_v2_favorites"))).toHaveLength(1);
    await run(message("/favorites"));
    expect(calls.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data).toBe("event:atlanta:atleagle:puptea");
    await run(message("/unfavorite"));
    expect(JSON.parse(store.get("beacon_v2_favorites"))).toEqual([]);
    expect(store.get("all_scan_total")).toBe("50");
  });
  it("preserves and restores the previous destination", async () => {
    await run(callback("event:atlanta:atleagle:puptea"));
    await run(callback("event:atlanta:heretic:pupnight"));
    await run(message("/recent"));
    expect(calls.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data).toBe("event:atlanta:atleagle:puptea");
    await run(message("/last"));
    expect(store.get("current_event")).toBe("puptea");
    expect(JSON.parse(store.get("beacon_v2_recent"))[0].eventKey).toBe("pupnight");
    await run(callback("event:atlanta:atleagle:puptea"));
    expect(JSON.parse(store.get("beacon_v2_recent"))[0].eventKey).toBe("pupnight");
  });
  it("handles empty or malformed shortcut storage", async () => {
    store.set("beacon_v2_favorites", "not json");
    await run(message("/favorites"));
    expect(calls.at(-1).body.text).toContain("No favorites yet");
    await run(message("/last"));
    expect(calls.at(-1).body.text).toContain("No previous destination");
    expect(env.RUFF_KV.put).not.toHaveBeenCalled();
  });
  it("shows shortcuts from the inline menu", async () => {
    await run(message("/beacon"));
    const buttons = calls[0].body.reply_markup.inline_keyboard.flat();
    expect(buttons.some(b => b.callback_data === "show:favorites")).toBe(true);
    expect(buttons.some(b => b.callback_data === "show:recent")).toBe(true);
    await run(callback("show:favorites"));
    expect(calls.at(-2).body.text).toContain("No favorites yet");
  });
  it("sends four bounded statistics sections using six storage reads", async () => {
    store.set("all_scan_total", "12");
    store.set("all_scan_city_atlanta", "12");
    expect((await run(message("/stats"))).status).toBe(200);
    expect(calls).toHaveLength(4);
    expect(calls.map(c => c.body.text)).toEqual([expect.stringContaining("All-time total"), expect.stringContaining("CITY"), expect.stringContaining("VENUE"), expect.stringContaining("EVENT")]);
    expect(calls.every(c => c.body.text.length < 4000)).toBe(true);
    expect(env.RUFF_KV.get).toHaveBeenCalledTimes(6);
    expect(env.RUFF_KV.get.mock.calls.some(([keys]) => Array.isArray(keys) && keys.length === 96)).toBe(true);
  });
});
