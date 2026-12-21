/* Encryption of what the app keeps in the phone's storage (AsyncStorage): the
   punch outbox and the copies of screens' data.

   - One key per install: 32 random bytes (expo-crypto), kept in the Android
     Keystore / iOS Keychain through expo-secure-store ("when unlocked, this
     device only": not in backups, not on another phone). It is read once and
     then held in memory. It is never logged and never leaves this file.
   - XChaCha20-Poly1305 (@noble/ciphers, pure JavaScript: Hermes has no
     WebCrypto). A new random 24-byte nonce for every write.
   - Each value is bound to the name of the storage key it is written under
     (associated data): a sealed value copied under another key does not open.
   - Stored form:  "wq1." + base64( nonce[24] | ciphertext | tag[16] ).
     Stored JSON never starts like that, so a value written by an earlier
     build is recognised and still read.

   What a caller can get:
     VaultUnavailable  no key can be had right now (the Keystore did not
                       answer, could not keep a new key, no random numbers).
                       Nothing is known about the stored value: it must not
                       be written over.
     VaultOpenError    the value is not one this key sealed under this name:
                       damaged, tampered with, moved, or sealed with a key
                       that is gone (reinstall, restore on another phone,
                       Keystore reset). A missing key is replaced by a new
                       one, so a lost key shows up here.

   The web build (previews and screenshots, demo data) has no Keystore: there
   `seal` returns the text as it is. */
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { secure } from "../auth/secure";

/** Name of the key in the Keystore / Keychain. */
export const VAULT_KEY_NAME = "waqti.vault.key.v1";
export const SEALED_PREFIX = "wq1.";
const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const TAG_BYTES = 16;
/** The Keystore is given this long to answer. */
export const KEY_TIMEOUT_MS = 8_000;
/** After a failure, the Keystore is not asked again before this long. */
export const KEY_RETRY_MS = 30_000;

export class VaultUnavailable extends Error {}
export class VaultOpenError extends Error {}

/** False on the web: values are stored as they are. */
export const vaultEnabled = () => Platform.OS !== "web";
export const isSealed = (stored: string) => stored.startsWith(SEALED_PREFIX);

// ---------- bytes and text ----------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_REV = /* @__PURE__ */ (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();
const CHUNK = 8192;

export function toBase64(b: Uint8Array): string {
  const parts: string[] = [];
  const codes: number[] = [];
  const n = b.length;
  for (let i = 0; i < n; i += 3) {
    const rest = n - i;
    const x = (b[i] << 16) | ((rest > 1 ? b[i + 1] : 0) << 8) | (rest > 2 ? b[i + 2] : 0);
    codes.push(B64.charCodeAt(x >>> 18), B64.charCodeAt((x >>> 12) & 63), rest > 1 ? B64.charCodeAt((x >>> 6) & 63) : 61, rest > 2 ? B64.charCodeAt(x & 63) : 61);
    if (codes.length >= CHUNK) {
      parts.push(String.fromCharCode.apply(null, codes));
      codes.length = 0;
    }
  }
  if (codes.length) parts.push(String.fromCharCode.apply(null, codes));
  return parts.join("");
}

/** Strict: the standard alphabet, padded, nothing else. null when it is not that. */
export function fromBase64(s: string, from = 0): Uint8Array | null {
  const len = s.length - from;
  if (len < 0 || len % 4 !== 0) return null;
  if (len === 0) return new Uint8Array(0);
  const pad = s.charCodeAt(s.length - 1) !== 61 ? 0 : s.charCodeAt(s.length - 2) !== 61 ? 1 : 2;
  const out = new Uint8Array((len / 4) * 3 - pad);
  let o = 0;
  for (let i = from; i < s.length; i += 4) {
    const last = i + 4 === s.length;
    const c2 = s.charCodeAt(i + 2);
    const c3 = s.charCodeAt(i + 3);
    const a = B64_REV[s.charCodeAt(i)] ?? -1;
    const b = B64_REV[s.charCodeAt(i + 1)] ?? -1;
    const c = last && pad === 2 ? 0 : (B64_REV[c2] ?? -1);
    const d = last && pad >= 1 ? 0 : (B64_REV[c3] ?? -1);
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    const x = (a << 18) | (b << 12) | (c << 6) | d;
    // The bits that padding leaves unused must be zero: one text for one value.
    if (last && ((pad === 2 && (b & 15) !== 0) || (pad === 1 && (c & 3) !== 0))) return null;
    out[o++] = x >>> 16;
    if (o < out.length) out[o++] = (x >>> 8) & 255;
    if (o < out.length) out[o++] = x & 255;
  }
  return out;
}

/** UTF-8, written here because Hermes has not always had TextDecoder. A lone surrogate becomes U+FFFD. */
export function utf8Encode(s: string): Uint8Array {
  let out = new Uint8Array(s.length + 16);
  let o = 0;
  for (let i = 0; i < s.length; i++) {
    if (o + 4 > out.length) {
      const bigger = new Uint8Array(out.length * 2 + 4);
      bigger.set(out);
      out = bigger;
    }
    let c = s.charCodeAt(i);
    if (c < 0x80) {
      out[o++] = c;
      continue;
    }
    if (c >= 0xd800 && c <= 0xdfff) {
      const next = c <= 0xdbff && i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
        i++;
      } else c = 0xfffd;
    }
    if (c < 0x800) {
      out[o++] = 0xc0 | (c >> 6);
    } else if (c < 0x10000) {
      out[o++] = 0xe0 | (c >> 12);
      out[o++] = 0x80 | ((c >> 6) & 63);
    } else {
      out[o++] = 0xf0 | (c >> 18);
      out[o++] = 0x80 | ((c >> 12) & 63);
      out[o++] = 0x80 | ((c >> 6) & 63);
    }
    out[o++] = 0x80 | (c & 63);
  }
  return out.subarray(0, o);
}

/** Decodes what `utf8Encode` wrote. Only ever given authenticated bytes; anything malformed becomes U+FFFD. */
export function utf8Decode(b: Uint8Array): string {
  const parts: string[] = [];
  const codes: number[] = [];
  const n = b.length;
  let i = 0;
  while (i < n) {
    const c = b[i++];
    if (c < 0x80) codes.push(c);
    else {
      const more = c >= 0xf0 && c <= 0xf4 ? 3 : c >= 0xe0 ? 2 : c >= 0xc2 ? 1 : -1;
      let cp = more === 3 ? c & 7 : more === 2 ? c & 15 : c & 31;
      let ok = more > 0 && i + more <= n;
      for (let k = 0; ok && k < more; k++) {
        const x = b[i + k];
        if ((x & 0xc0) !== 0x80) ok = false;
        else cp = (cp << 6) | (x & 63);
      }
      if (ok && ((more === 2 && cp < 0x800) || (more === 3 && cp < 0x10000) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))) ok = false;
      if (!ok) codes.push(0xfffd);
      else {
        i += more;
        if (cp < 0x10000) codes.push(cp);
        else {
          cp -= 0x10000;
          codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        }
      }
    }
    if (codes.length >= CHUNK) {
      parts.push(String.fromCharCode.apply(null, codes));
      codes.length = 0;
    }
  }
  if (codes.length) parts.push(String.fromCharCode.apply(null, codes));
  return parts.join("");
}

// ---------- sealing with a given key ----------

const aad = (name: string) => utf8Encode(`waqti.vault.v1\n${name}`);

/** Seals `plain` for the storage key `name`. `nonce` must be 24 fresh random bytes. */
export function sealWith(key: Uint8Array, name: string, plain: string, nonce: Uint8Array): string {
  if (key.length !== KEY_BYTES || nonce.length !== NONCE_BYTES) throw new VaultUnavailable("bad key or nonce");
  const box = xchacha20poly1305(key, nonce, aad(name)).encrypt(utf8Encode(plain));
  const out = new Uint8Array(NONCE_BYTES + box.length);
  out.set(nonce);
  out.set(box, NONCE_BYTES);
  return SEALED_PREFIX + toBase64(out);
}

/** The text sealed under `name` with `key`, or VaultOpenError. Never returns anything that was not sealed so. */
export function openWith(key: Uint8Array, name: string, stored: string): string {
  if (!isSealed(stored)) throw new VaultOpenError("not sealed");
  const bytes = fromBase64(stored, SEALED_PREFIX.length);
  if (!bytes || bytes.length < NONCE_BYTES + TAG_BYTES) throw new VaultOpenError("not sealed");
  let plain: Uint8Array;
  try {
    plain = xchacha20poly1305(key, bytes.subarray(0, NONCE_BYTES), aad(name)).decrypt(bytes.subarray(NONCE_BYTES));
  } catch {
    throw new VaultOpenError("does not open");
  }
  return utf8Decode(plain);
}

// ---------- the key of this install ----------

let key: Uint8Array | null = null;
let keyLoad: Promise<Uint8Array> | null = null;
let failedAt: number | null = null;

function within<T>(p: Promise<T>, ms = KEY_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new VaultUnavailable("the keystore did not answer")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function random(n: number): Uint8Array {
  let b: unknown;
  try {
    b = Crypto.getRandomBytes(n);
  } catch {
    throw new VaultUnavailable("no random numbers");
  }
  // A generator that is not there must not hand us a key or a nonce made of zeros.
  if (!(b instanceof Uint8Array) || b.length !== n || b.every((x) => x === 0)) throw new VaultUnavailable("no random numbers");
  return b;
}

async function loadKey(): Promise<Uint8Array> {
  let stored: string | null;
  try {
    stored = await within(Promise.resolve(secure.get(VAULT_KEY_NAME)));
  } catch {
    // Not "there is none": it could not be read (phone locked, Keystore busy). Whatever it sealed is still good.
    throw new VaultUnavailable("the key could not be read");
  }
  const have = typeof stored === "string" ? fromBase64(stored) : null;
  if (have && have.length === KEY_BYTES) return have;
  // None: first start, reinstall, restore on another phone, or a Keystore that was reset.
  const fresh = random(KEY_BYTES);
  const text = toBase64(fresh);
  try {
    await within(Promise.resolve(secure.set(VAULT_KEY_NAME, text)));
    // Sealing with a key that was not really kept would lose everything at the next start: read it back.
    if ((await within(Promise.resolve(secure.get(VAULT_KEY_NAME)))) !== text) throw new Error("not kept");
  } catch {
    throw new VaultUnavailable("the key could not be kept");
  }
  return fresh;
}

/** The key, read (or made) once. After a failure the Keystore is asked again, but not before KEY_RETRY_MS:
    a Keystore that does not answer must not make every write wait for it. */
function vaultKey(): Promise<Uint8Array> {
  if (key) return Promise.resolve(key);
  if (keyLoad) return keyLoad;
  if (failedAt !== null && Math.abs(Date.now() - failedAt) < KEY_RETRY_MS) return Promise.reject(new VaultUnavailable("the key could not be had a moment ago"));
  const load: Promise<Uint8Array> = loadKey().then(
    (k) => {
      key = k;
      failedAt = null;
      if (keyLoad === load) keyLoad = null;
      return k;
    },
    (e) => {
      failedAt = Date.now();
      if (keyLoad === load) keyLoad = null;
      throw e instanceof VaultUnavailable ? e : new VaultUnavailable("the key could not be had");
    },
  );
  keyLoad = load;
  return load;
}

/** `plain` as it must be stored under the storage key `name`. Throws VaultUnavailable. */
export async function seal(name: string, plain: string): Promise<string> {
  if (!vaultEnabled()) return plain;
  const k = await vaultKey();
  return sealWith(k, name, plain, random(NONCE_BYTES));
}

/** What was sealed under `name`. Throws VaultUnavailable (try later) or VaultOpenError (not ours to read). */
export async function open(name: string, stored: string): Promise<string> {
  if (!isSealed(stored)) throw new VaultOpenError("not sealed");
  return openWith(await vaultKey(), name, stored);
}

/** Tests only: forget the key held in memory, as a killed app would. */
export function __resetVaultForTests() {
  key = null;
  keyLoad = null;
  failedAt = null;
}
