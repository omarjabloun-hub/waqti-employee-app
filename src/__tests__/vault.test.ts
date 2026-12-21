import AsyncStorage from "@react-native-async-storage/async-storage";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  KEY_RETRY_MS, KEY_TIMEOUT_MS, SEALED_PREFIX, VAULT_KEY_NAME, VaultOpenError, VaultUnavailable,
  __resetVaultForTests, fromBase64, isSealed, open, openWith, seal, sealWith, toBase64, utf8Decode, utf8Encode,
} from "../offline/vault";

const keystore = SecureStore as unknown as { __reset: () => void; __fail: (on: boolean) => void; __peek: () => Record<string, string> };
/** The platform's own coders, to compare with. */
const latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join("");
const stdBase64 = (b: Uint8Array) => btoa(latin1(b));
const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
const bytes = (n: number, from = 0) => Uint8Array.from({ length: n }, (_, i) => (from + i * 7) & 255);
const KEY = bytes(32, 1);
const NONCE = bytes(24, 100);
const NAME = "waqti.outbox.v2";
/** A stored value with one bit of its bytes flipped. */
const flip = (stored: string, byte: number, bit = 0) => {
  const b = fromBase64(stored, SEALED_PREFIX.length)!;
  b[byte] ^= 1 << bit;
  return SEALED_PREFIX + toBase64(b);
};

beforeEach(async () => {
  __resetVaultForTests();
  keystore.__reset();
  await AsyncStorage.clear();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("the cipher is the one it says", () => {
  it("XChaCha20-Poly1305 gives the published test vector (draft-irtf-cfrg-xchacha-03, A.3.1)", () => {
    const plain = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
    const key = hex("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f");
    const nonce = hex("404142434445464748494a4b4c4d4e4f5051525354555657");
    const aad = hex("50515253c0c1c2c3c4c5c6c7");
    const box = xchacha20poly1305(key, nonce, aad).encrypt(plain);
    const out = hexOf(box);
    expect(out.slice(0, 64)).toBe("bd6d179d3e83d43b9576579493c0e939572a1700252bfaccbed2902c21396cbb");
    expect(out.slice(-32)).toBe("c0875924c1c7987947deafd8780acf49");
    expect(new TextDecoder().decode(xchacha20poly1305(key, nonce, aad).decrypt(box))).toContain("sunscreen");
  });
});

describe("bytes and text", () => {
  it("base64 is the standard one, both ways, for every length", () => {
    for (let n = 0; n < 200; n++) {
      const b = bytes(n, n);
      const text = toBase64(b);
      expect(text).toBe(stdBase64(b));
      expect(Array.from(fromBase64(text)!)).toEqual(Array.from(b));
    }
    const big = bytes(70_001, 3);
    expect(toBase64(big)).toBe(stdBase64(big));
    expect(hexOf(fromBase64(toBase64(big))!)).toBe(hexOf(big));
  });

  it("base64 that is not exactly that is refused", () => {
    for (const bad of ["abc", "ab=c", "a===", "ab c", "abc-", "abc_", "é===", "QUJD\n", "QR==", "QUF="]) expect(fromBase64(bad)).toBeNull();
    expect(fromBase64("QQ==")).toEqual(Uint8Array.of(65));
  });

  it("text goes to UTF-8 and back like the platform's own coder", () => {
    for (const s of ["", "Entrée enregistrée", "تسجيل الدخول · جانفي", "🕘 08:00 → 17:00 𝄞", "a\u0000b", "€ß\u07ff\u0800\uffff", "x".repeat(20_000) + "é"]) {
      expect(Array.from(utf8Encode(s))).toEqual(Array.from(new TextEncoder().encode(s)));
      expect(utf8Decode(utf8Encode(s))).toBe(s);
    }
    // Half a pair is not text: it becomes U+FFFD, as with TextEncoder.
    for (const s of ["a\ud800", "\udc00b", "\ud800\ud800\udc00"]) expect(Array.from(utf8Encode(s))).toEqual(Array.from(new TextEncoder().encode(s)));
    for (const b of [[0xff], [0xc0, 0x80], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe2, 0x82], [0x61, 0x80, 0x62]])
      expect(utf8Decode(Uint8Array.from(b))).toContain("\ufffd");
  });
});

describe("sealing", () => {
  const plain = JSON.stringify({ v: 2, items: [{ client_id: "c-0001", latitude: 35.8256, longitude: 10.6084, note: "الدخول · entrée 🕘" }] });

  it("what is sealed opens to the same text, and shows nothing of it", () => {
    const s = sealWith(KEY, NAME, plain, NONCE);
    expect(isSealed(s)).toBe(true);
    expect(s).not.toContain("c-0001");
    expect(atob(s.slice(SEALED_PREFIX.length))).not.toContain("35.8256");
    expect(openWith(KEY, NAME, s)).toBe(plain);
    // nonce + text + tag
    expect(fromBase64(s, SEALED_PREFIX.length)!.length).toBe(24 + utf8Encode(plain).length + 16);
    expect(openWith(KEY, NAME, sealWith(KEY, NAME, "", NONCE))).toBe("");
  });

  it("any flipped bit is an error, never garbage", () => {
    const s = sealWith(KEY, NAME, plain, NONCE);
    const n = fromBase64(s, SEALED_PREFIX.length)!.length;
    for (let i = 0; i < n; i++) expect(() => openWith(KEY, NAME, flip(s, i, i % 8))).toThrow(VaultOpenError);
  });

  it("cut short, lengthened, emptied or not base64: an error", () => {
    const s = sealWith(KEY, NAME, plain, NONCE);
    for (const bad of [s.slice(0, -4), s.slice(0, 40), SEALED_PREFIX, s + "AAAA", s.replace("wq1.", "wq1.!"), s.slice(0, -1) + "*", plain, ""]) expect(() => openWith(KEY, NAME, bad)).toThrow(VaultOpenError);
  });

  it("another key does not open it", () => {
    const s = sealWith(KEY, NAME, plain, NONCE);
    const other = Uint8Array.from(KEY);
    other[31] ^= 1;
    expect(() => openWith(other, NAME, s)).toThrow(VaultOpenError);
  });

  it("a value moved under another storage key does not open", () => {
    const s = sealWith(KEY, NAME, plain, NONCE);
    for (const name of ["waqti.outbox.v1", "waqti.outbox.v2 ", "waqti.cache.s::week", ""]) expect(() => openWith(KEY, name, s)).toThrow(VaultOpenError);
  });

  it("a key or a nonce of the wrong size is refused", () => {
    expect(() => sealWith(KEY.subarray(1), NAME, plain, NONCE)).toThrow(VaultUnavailable);
    expect(() => sealWith(KEY, NAME, plain, NONCE.subarray(1))).toThrow(VaultUnavailable);
  });

  it("a copy of a screen's data (60 kB, Arabic) is sealed and opened quickly", () => {
    const big = JSON.stringify({ data: Array.from({ length: 800 }, (_, i) => ({ id: i, name: "محمد بن علي", shift: "08:00–17:00", note: "Équipe du matin · صباح" })), at: 1 });
    expect(big.length).toBeGreaterThan(40_000);
    const t0 = performance.now();
    const s = sealWith(KEY, "waqti.cache.s::week", big, NONCE);
    expect(openWith(KEY, "waqti.cache.s::week", s)).toBe(big);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("the key of this install", () => {
  it("is made once, 32 random bytes, kept in the keystore only, and used again after a restart", async () => {
    const a = await seal(NAME, "one");
    const kept = keystore.__peek()[VAULT_KEY_NAME];
    expect(fromBase64(kept)!.length).toBe(32);
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
    __resetVaultForTests(); // the app is killed
    expect(await open(NAME, a)).toBe("one");
    expect(keystore.__peek()[VAULT_KEY_NAME]).toBe(kept);
    expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
    expect((SecureStore.setItemAsync as jest.Mock).mock.calls[0][2]).toEqual({ keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  });

  it("every write has its own nonce", async () => {
    const all = await Promise.all(Array.from({ length: 50 }, () => seal(NAME, "same text")));
    expect(new Set(all).size).toBe(50);
    expect(new Set(all.map((s) => s.slice(0, 20))).size).toBe(50);
  });

  it("many callers at the first start get one key", async () => {
    const [a, b, c] = await Promise.all([seal(NAME, "a"), seal(NAME, "b"), seal("other", "c")]);
    expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
    expect(await open(NAME, a)).toBe("a");
    expect(await open(NAME, b)).toBe("b");
    expect(await open("other", c)).toBe("c");
  });

  it("a lost key is replaced: what the old one sealed does not open, and says so", async () => {
    const old = await seal(NAME, "before");
    __resetVaultForTests();
    keystore.__reset(); // restore on another phone, reinstall, keystore reset
    await expect(open(NAME, old)).rejects.toBeInstanceOf(VaultOpenError);
    expect(await open(NAME, await seal(NAME, "after"))).toBe("after");
  });

  it("a stored key that is not a key is replaced", async () => {
    await SecureStore.setItemAsync(VAULT_KEY_NAME, "not a key");
    expect(await open(NAME, await seal(NAME, "x"))).toBe("x");
    expect(fromBase64(keystore.__peek()[VAULT_KEY_NAME])!.length).toBe(32);
  });

  it("a keystore that cannot be read gives no key and makes none; it is asked again later", async () => {
    jest.useFakeTimers();
    try {
      const sealed = await seal(NAME, "kept");
      const kept = keystore.__peek()[VAULT_KEY_NAME];
      __resetVaultForTests();
      keystore.__fail(true);
      await expect(open(NAME, sealed)).rejects.toBeInstanceOf(VaultUnavailable);
      await expect(seal(NAME, "y")).rejects.toBeInstanceOf(VaultUnavailable);
      keystore.__fail(false);
      // Not asked again at once.
      await expect(seal(NAME, "y")).rejects.toBeInstanceOf(VaultUnavailable);
      jest.advanceTimersByTime(KEY_RETRY_MS + 1);
      expect(await open(NAME, sealed)).toBe("kept");
      expect(keystore.__peek()[VAULT_KEY_NAME]).toBe(kept);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a keystore that never answers is given up", async () => {
    jest.useFakeTimers();
    try {
      (SecureStore.getItemAsync as jest.Mock).mockImplementationOnce(() => new Promise(() => undefined));
      const p = seal(NAME, "x");
      const seen = expect(p).rejects.toBeInstanceOf(VaultUnavailable);
      await jest.advanceTimersByTimeAsync(KEY_TIMEOUT_MS + 1);
      await seen;
    } finally {
      jest.useRealTimers();
    }
  });

  it("a new key that the keystore did not really keep is not used", async () => {
    (SecureStore.setItemAsync as jest.Mock).mockImplementationOnce(async () => undefined); // says yes, keeps nothing
    await expect(seal(NAME, "x")).rejects.toBeInstanceOf(VaultUnavailable);
    (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error("keystore full"));
    __resetVaultForTests();
    await expect(seal(NAME, "x")).rejects.toBeInstanceOf(VaultUnavailable);
  });

  it("no random numbers, or zeros for random numbers: no key and no sealing", async () => {
    const spy = jest.spyOn(Crypto, "getRandomBytes").mockImplementation((n: number) => new Uint8Array(n));
    await expect(seal(NAME, "x")).rejects.toBeInstanceOf(VaultUnavailable);
    expect(keystore.__peek()[VAULT_KEY_NAME]).toBeUndefined();
    spy.mockImplementation(() => {
      throw new Error("no native module");
    });
    __resetVaultForTests();
    await expect(seal(NAME, "x")).rejects.toBeInstanceOf(VaultUnavailable);
  });

  it("the key is never printed", async () => {
    const out: unknown[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => jest.spyOn(console, m).mockImplementation((...a: unknown[]) => void out.push(...a)));
    const s = await seal(NAME, "x");
    await expect(open("elsewhere", s)).rejects.toBeInstanceOf(VaultOpenError);
    keystore.__fail(true);
    __resetVaultForTests();
    await expect(seal(NAME, "x")).rejects.toBeInstanceOf(VaultUnavailable);
    expect(out).toEqual([]);
    spies.forEach((x) => x.mockRestore());
  });

  it("on the web (previews) values are stored as they are and no key is made", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    expect(await seal(NAME, "plain")).toBe("plain");
    expect(keystore.__peek()).toEqual({});
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });
});
