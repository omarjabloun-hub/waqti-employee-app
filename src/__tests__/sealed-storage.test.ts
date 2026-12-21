/* The outbox and the read cache on a phone whose storage is sealed (offline/vault):
   coming from a build that wrote in clear, and when the key is gone or cannot be read. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  OUTBOX_CORRUPT_PREFIX, OUTBOX_KEY, OUTBOX_KEY_V1, SEND_DEADLINE_MS,
  __resetOutboxForTests, activate, deactivate, enqueue, loadOutbox, outboxView, whenIdle, type Item,
} from "../offline/outbox";
import { CACHE_PREFIX, readCached, trimCache, writeCached } from "../offline/storage";
import { KEY_RETRY_MS, SEALED_PREFIX, VAULT_KEY_NAME, __resetVaultForTests, fromBase64, isSealed, open, seal, toBase64 } from "../offline/vault";

jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });

const keystore = SecureStore as unknown as { __reset: () => void; __fail: (on: boolean) => void; __peek: () => Record<string, string> };
const A = "v3|https://rh.example.tn|tenant-1|user-a";
const punch = (id: string, direction: Item["direction"] = "in") => ({ scope: A, direction, client_id: id, occurred_at: "2026-12-21T07:00:00.000Z", latitude: 35.8256, longitude: 10.6084, accuracy_m: 12 });
const storedPunch = (id: string, over: Partial<Item> = {}) => ({ ...punch(id), device_at: "2026-12-21T07:00:00.000Z", clock_offset_ms: 0, status: "pending", attempts: 0, ...over });
const raw = (key = OUTBOX_KEY) => AsyncStorage.getItem(key);
const items = async () => (JSON.parse(await open(OUTBOX_KEY, (await raw())!)) as { items: Item[] }).items;
const ids = (list: Item[]) => list.map((i) => i.client_id);
const asides = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(OUTBOX_CORRUPT_PREFIX));
const tick = () => jest.advanceTimersByTimeAsync(0);
/** The app is killed and started again: memory is gone, the phone's storage and keystore are as they were. */
const restart = () => {
  deactivate();
  __resetOutboxForTests();
  __resetVaultForTests();
};
const netError = () => new TypeError("Network request failed");
const setItem = AsyncStorage.setItem as jest.Mock;
/** The phone's storage refuses the writes whose key passes `match`, until the returned function is called. */
function failWrites(match: (key: string) => boolean) {
  const real = setItem.getMockImplementation()!;
  setItem.mockImplementation((k: string, v: string) => (match(k) ? Promise.reject(new Error("disk full")) : real(k, v)));
  return () => void setItem.mockImplementation(real);
}

beforeEach(async () => {
  restart();
  keystore.__reset();
  await AsyncStorage.clear();
  jest.clearAllTimers();
  jest.clearAllMocks();
});

afterEach(async () => {
  deactivate();
  await jest.advanceTimersByTimeAsync(SEND_DEADLINE_MS + 1_000);
  await whenIdle();
});

describe("the queue on the phone is sealed", () => {
  it("nothing of a punch can be read in the stored value", async () => {
    await enqueue(punch("sealed-0001"));
    const stored = (await raw())!;
    expect(isSealed(stored)).toBe(true);
    const visible = stored + atob(stored.slice(SEALED_PREFIX.length));
    for (const secret of ["sealed-0001", "35.8256", "10.6084", "user-a", "occurred_at"]) expect(visible).not.toContain(secret);
    expect(ids(await items())).toEqual(["sealed-0001"]);
    // The key is in the keystore and nowhere in the storage.
    const key = keystore.__peek()[VAULT_KEY_NAME];
    expect(key).toBeTruthy();
    for (const [, v] of await AsyncStorage.multiGet(await AsyncStorage.getAllKeys())) expect(v).not.toContain(key);
  });

  it("a sealed queue is read again after a restart and sent once", async () => {
    await enqueue(punch("again-0001"));
    await enqueue(punch("again-0002", "out"));
    restart();
    const sent: string[] = [];
    activate(A, async (q) => (sent.push(q.client_id), { id: `srv-${q.client_id}`, direction: q.direction }));
    await loadOutbox();
    await tick();
    await whenIdle();
    expect(sent).toEqual(["again-0001", "again-0002"]);
    expect((await items()).map((i) => i.status)).toEqual(["sent", "sent"]);
    expect(await asides()).toEqual([]);
    expect(outboxView().storageProblem).toBeNull();
  });
});

describe("coming from a build that stored the queue in clear", () => {
  const clear = () => JSON.stringify({ v: 2, rev: "old.7", items: [storedPunch("old-00001", { attempts: 3 }), storedPunch("old-00002", { direction: "out" })] });

  it("the queue is read, then sealed in place; every punch is kept as it was", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, clear());
    activate(A, async () => {
      throw netError();
    });
    await loadOutbox();
    await tick();
    expect(isSealed((await raw())!)).toBe(true);
    const after = await items();
    expect(ids(after)).toEqual(["old-00001", "old-00002"]);
    expect(after[0]).toMatchObject({ latitude: 35.8256, longitude: 10.6084, occurred_at: "2026-12-21T07:00:00.000Z", scope: A });
    expect(outboxView().unsent).toBe(2);
    expect(outboxView().storageProblem).toBeNull();
    expect(await asides()).toEqual([]);
  });

  it("killed before the sealed queue is written: the clear one is still there, and the next start seals it", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, clear());
    const heal = failWrites((k) => k === OUTBOX_KEY); // the write of the sealed queue never lands
    await loadOutbox();
    await tick();
    expect(await raw()).toBe(clear());
    expect(ids(outboxView().items)).toEqual([]); // no account open; the punches are in memory all the same
    expect(outboxView().storageProblem).toBe("write");
    heal();
    restart(); // the key was made and kept at the first start
    expect(keystore.__peek()[VAULT_KEY_NAME]).toBeTruthy();
    activate(A, async () => {
      throw netError();
    });
    await loadOutbox();
    await tick();
    expect(ids(await items())).toEqual(["old-00001", "old-00002"]);
    expect(outboxView().unsent).toBe(2);
    expect(outboxView().storageProblem).toBeNull();
  });

  it("starting again and again changes nothing more", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, clear());
    await loadOutbox();
    await tick();
    const first = await items();
    for (let i = 0; i < 3; i++) {
      restart();
      await loadOutbox();
      await tick();
    }
    expect(await items()).toEqual(first);
    expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
    expect(await asides()).toEqual([]);
  });

  it("a punch made while the old queue is being read is kept with it", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, clear());
    await enqueue(punch("new-00001")); // first thing after the update, before anything was loaded
    expect(ids(await items())).toEqual(["old-00001", "old-00002", "new-00001"]);
  });

  it("the very first format is still taken over, and sealed", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY_V1, JSON.stringify([{ client_id: "mab1cd-x1y2z3w4", direction: "in", occurred_at: "2026-12-19T07:00:00Z", status: "pending", attempts: 1 }]));
    await loadOutbox();
    await tick();
    expect(ids(await items())).toEqual(["mab1cd-x1y2z3w4"]);
    expect(await raw(OUTBOX_KEY_V1)).toBeNull();
  });

  it("a damaged clear queue is kept aside sealed, and copies kept aside in clear by earlier builds are sealed", async () => {
    const earlier = `${OUTBOX_CORRUPT_PREFIX}1766000000000`;
    await AsyncStorage.setItem(earlier, '[{"client_id":"aside-0001","latitude":35.8');
    await AsyncStorage.setItem(OUTBOX_KEY, '{"v":2,"items":[{"client_id":"lost-0001","latitude":35.8');
    await loadOutbox();
    await tick();
    const keys = await asides();
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(isSealed((await raw(k))!)).toBe(true);
    expect(await open(earlier, (await raw(earlier))!)).toContain("aside-0001");
    const mine = keys.find((k) => k !== earlier)!;
    expect(await open(mine, (await raw(mine))!)).toContain("lost-0001");
    expect(outboxView().storageProblem).toBe("corrupt");
  });
});

describe("the key is gone (restore on another phone, keystore reset)", () => {
  async function sealedThenKeyLost() {
    await enqueue(punch("orphan-001"));
    await enqueue(punch("orphan-002", "out"));
    const blob = (await raw())!;
    restart();
    keystore.__reset();
    return blob;
  }

  it("the queue that cannot be opened is kept aside untouched and reported; it is not dropped in silence", async () => {
    const blob = await sealedThenKeyLost();
    activate(A, async () => {
      throw netError();
    });
    await loadOutbox();
    await tick();
    expect(outboxView().storageProblem).toBe("corrupt");
    const keys = await asides();
    expect(keys).toHaveLength(1);
    expect(await raw(keys[0])).toBe(blob);
    expect(outboxView().items).toEqual([]);
  });

  it("the app goes on working with a new key, and the copy stays", async () => {
    const blob = await sealedThenKeyLost();
    await loadOutbox();
    const { durable } = await enqueue(punch("fresh-0001"));
    expect(durable).toBe(true);
    expect(ids(await items())).toEqual(["fresh-0001"]);
    restart();
    await loadOutbox();
    await tick();
    const keys = await asides();
    expect(keys).toHaveLength(1); // not copied again at each start
    expect(await raw(keys[0])).toBe(blob);
    expect(ids(await items())).toEqual(["fresh-0001"]);
  });

  it("if no copy can be written, the stored queue is not written over", async () => {
    const blob = await sealedThenKeyLost();
    const heal = failWrites((k) => k.startsWith(OUTBOX_CORRUPT_PREFIX));
    await loadOutbox();
    const { durable } = await enqueue(punch("fresh-0002"));
    expect(durable).toBe(false);
    expect(await raw()).toBe(blob);
    expect(outboxView().storageProblem).toBe("write");
    heal();
    const next = await enqueue(punch("fresh-0003", "out"));
    expect(next.durable).toBe(true);
    const keys = await asides();
    expect(keys).toHaveLength(1);
    expect(await raw(keys[0])).toBe(blob);
    expect(ids(await items())).toEqual(["fresh-0002", "fresh-0003"]);
  });

  it("a sealed queue that was tampered with is treated the same way", async () => {
    await enqueue(punch("tamper-001"));
    const b = fromBase64((await raw())!, SEALED_PREFIX.length)!;
    b[40] ^= 4;
    const bad = SEALED_PREFIX + toBase64(b);
    await AsyncStorage.setItem(OUTBOX_KEY, bad);
    restart();
    await loadOutbox();
    await tick();
    expect(outboxView().storageProblem).toBe("corrupt");
    expect(await raw((await asides())[0])).toBe(bad);
  });

  it("a sealed value copied from another storage key is not taken for the queue", async () => {
    const forged = await seal(`${CACHE_PREFIX}s::week`, JSON.stringify({ v: 2, items: [storedPunch("forged-001")] }));
    await AsyncStorage.setItem(OUTBOX_KEY, forged);
    await loadOutbox();
    await tick();
    expect(outboxView().storageProblem).toBe("corrupt");
    activate(A, async () => {
      throw netError();
    });
    await tick();
    expect(outboxView().items).toEqual([]);
    expect(await raw((await asides())[0])).toBe(forged);
  });
});

describe("the key cannot be read right now (keystore not answering)", () => {
  it("the stored queue is left exactly as it is, the problem is shown, and punches are still sent", async () => {
    await enqueue(punch("locked-001"));
    const blob = (await raw())!;
    restart();
    keystore.__fail(true);
    const sent: string[] = [];
    activate(A, async (q) => (sent.push(q.client_id), { id: `srv-${q.client_id}`, direction: q.direction }));
    await loadOutbox();
    await tick();
    expect(outboxView().storageProblem).toBe("read");
    expect(outboxView().loaded).toBe(true);
    const { durable } = await enqueue(punch("locked-002", "out"));
    expect(durable).toBe(false);
    expect(outboxView().storageProblem).toBe("write");
    await tick();
    await whenIdle();
    expect(sent).toEqual(["locked-002"]);
    expect(await raw()).toBe(blob);
    expect(await asides()).toEqual([]);
    expect(keystore.__peek()[VAULT_KEY_NAME]).toBeTruthy(); // and the key was not replaced
  });

  it("once the key can be read again, the stored punches come back in front of the new ones", async () => {
    await enqueue(punch("back-00001"));
    restart();
    keystore.__fail(true);
    await loadOutbox();
    await enqueue(punch("back-00002", "out"));
    keystore.__fail(false);
    jest.advanceTimersByTime(KEY_RETRY_MS + 1);
    const { durable } = await enqueue(punch("back-00003", "break_start"));
    expect(durable).toBe(true);
    expect(ids(await items())).toEqual(["back-00001", "back-00002", "back-00003"]);
    expect(outboxView().storageProblem).toBeNull();
    expect(await asides()).toEqual([]);
  });

  it("with no sealed queue to protect, a punch is written in clear rather than not at all, and sealed at the next good start", async () => {
    keystore.__fail(true);
    const { durable } = await enqueue(punch("plain-0001"));
    expect(durable).toBe(true);
    expect(JSON.parse((await raw())!).items[0].client_id).toBe("plain-0001");
    expect(outboxView().storageProblem).toBeNull();
    restart();
    keystore.__fail(false);
    await loadOutbox();
    await tick();
    expect(ids(await items())).toEqual(["plain-0001"]);
  });
});

describe("the read cache", () => {
  const name = `${CACHE_PREFIX}${A}::week:2026-12-21`;
  const entry = { data: { employee: "Amel Ben Salah", days: [{ date: "2026-12-21", minutes: 480 }] }, at: 1_766_300_000_000 };

  it("is sealed, with only its date outside", async () => {
    expect(await writeCached(name, entry)).toBe(true);
    const stored = JSON.parse((await raw(name))!) as { at: number; box: string };
    expect(Object.keys(stored).sort()).toEqual(["at", "box"]);
    expect(stored.at).toBe(entry.at);
    expect((await raw(name))!).not.toContain("Amel");
    expect(await readCached(name)).toEqual(entry);
    restart();
    expect(await readCached(name)).toEqual(entry);
  });

  it("is simply discarded when the key is gone", async () => {
    await writeCached(name, entry);
    restart();
    keystore.__reset();
    expect(await readCached(name)).toBeNull();
    await tick();
    expect(await raw(name)).toBeNull();
    // and works again with the new key
    await writeCached(name, entry);
    expect(await readCached(name)).toEqual(entry);
  });

  it("a damaged copy, or one moved from another key, is discarded", async () => {
    await writeCached(name, entry);
    const other = `${CACHE_PREFIX}${A}::week:2026-12-14`;
    await AsyncStorage.setItem(other, (await raw(name))!);
    expect(await readCached(other)).toBeNull();
    const stored = JSON.parse((await raw(name))!) as { at: number; box: string };
    await AsyncStorage.setItem(name, JSON.stringify({ at: stored.at, box: stored.box.slice(0, -8) + "AAAAAAA=" }));
    expect(await readCached(name)).toBeNull();
    await AsyncStorage.setItem(`${name}x`, "{oops");
    expect(await readCached(`${name}x`)).toBeNull();
    await tick();
    expect((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX))).toEqual([]);
  });

  it("while the key cannot be read: no copy is shown, none is deleted, and nothing is stored in clear", async () => {
    await writeCached(name, entry);
    const before = await raw(name);
    restart();
    keystore.__fail(true);
    expect(await readCached(name)).toBeNull();
    await tick();
    expect(await raw(name)).toBe(before);
    const other = `${CACHE_PREFIX}${A}::leave`;
    expect(await writeCached(other, entry)).toBe(false);
    expect(await raw(other)).toBeNull();
  });

  it("copies written in clear by an earlier build are still shown, and sealed at start", async () => {
    await AsyncStorage.setItem(name, JSON.stringify(entry));
    expect(await readCached(name)).toEqual(entry);
    expect(await trimCache(entry.at + 1000)).toBe(0);
    expect((await raw(name))!).not.toContain("Amel");
    expect(await readCached(name)).toEqual(entry);
    expect(await trimCache(entry.at + 2000)).toBe(0);
  });

  it("copies in clear are deleted at start when there is no key to seal them", async () => {
    await AsyncStorage.setItem(name, JSON.stringify(entry));
    keystore.__fail(true);
    expect(await trimCache(entry.at + 1000)).toBe(1);
    expect(await raw(name)).toBeNull();
  });

  it("on the web (previews) copies are stored as before", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    await writeCached(name, entry);
    expect(JSON.parse((await raw(name))!)).toEqual(entry);
    expect(await readCached(name)).toEqual(entry);
    expect(await trimCache(entry.at + 1000)).toBe(0);
    expect(JSON.parse((await raw(name))!)).toEqual(entry);
    jest.restoreAllMocks();
  });
});
