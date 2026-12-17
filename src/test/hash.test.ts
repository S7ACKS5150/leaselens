import { describe, expect, it } from "vitest";
import { isSha256Hex, sha256Blob, sha256Bytes, sha256DataUrl, sha256Text } from "../lib/hash";

describe("SHA-256 hashing (Web Crypto)", () => {
  it("hashes the empty string to the known digest", async () => {
    expect(await sha256Text("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("hashes 'abc' to the known NIST digest", async () => {
    expect(await sha256Text("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("hashes raw bytes and Blob identically to text", async () => {
    const bytes = new TextEncoder().encode("abc");
    expect(await sha256Bytes(bytes)).toBe(await sha256Text("abc"));
    expect(await sha256Blob(new Blob([bytes]))).toBe(await sha256Text("abc"));
  });

  it("hashes data URL payloads by their decoded bytes", async () => {
    const b64 = btoa("abc");
    expect(await sha256DataUrl(`data:image/png;base64,${b64}`)).toBe(await sha256Text("abc"));
  });

  it("detects a one-byte change", async () => {
    expect(await sha256Text("photo-a")).not.toBe(await sha256Text("photo-b"));
  });

  it("validates hex format", () => {
    expect(isSha256Hex("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")).toBe(true);
    expect(isSha256Hex("xyz")).toBe(false);
  });
});
