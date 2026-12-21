jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("@react-native-community/netinfo", () => require("@react-native-community/netinfo/jest/netinfo-mock.js"));
// The Keystore / Keychain, in memory. A test empties it with `require("expo-secure-store").__reset()`
// and makes it fail with `__fail(true)`.
jest.mock("expo-secure-store", () => {
  let store = {};
  let failing = false;
  const guard = () => {
    if (failing) throw new Error("keystore unavailable");
  };
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: jest.fn(async (k) => (guard(), k in store ? store[k] : null)),
    setItemAsync: jest.fn(async (k, v) => (guard(), void (store[k] = v))),
    deleteItemAsync: jest.fn(async (k) => (guard(), void delete store[k])),
    __reset: () => ((store = {}), (failing = false)),
    __fail: (on) => (failing = on),
    __peek: () => ({ ...store }),
  };
});
