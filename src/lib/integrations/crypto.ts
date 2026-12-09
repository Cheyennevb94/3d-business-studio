import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** AES-256-GCM met een server-sleutel (APP_ENCRYPTION_KEY). Tokens staan versleuteld in de database en worden enkel server-side ontsleuteld. */
function key() {
  const k = process.env.APP_ENCRYPTION_KEY;
  if (!k) throw new Error("APP_ENCRYPTION_KEY ontbreekt op de server.");
  const buf = Buffer.from(k, "base64");
  if (buf.length !== 32) throw new Error("APP_ENCRYPTION_KEY moet 32 bytes (base64) zijn.");
  return buf;
}
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}
export function decrypt(blob: string): string {
  const [v, iv, tag, data] = blob.split(".");
  if (v !== "v1") throw new Error("Onbekend versleutelformaat");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}
