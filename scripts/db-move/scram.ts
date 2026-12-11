import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

export function postgresScramVerifier(password: string, salt = randomBytes(16)) {
  // AppAI generates base64url passwords. Printable ASCII needs no SASLprep
  // normalization. Refuse other input so we never silently change a login.
  if (!/^[ -~]+$/.test(password)) throw new Error("Unsupported app role password encoding.");
  const iterations = 4096;
  const saltedPassword = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", saltedPassword).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest("base64");
  const serverKey = createHmac("sha256", saltedPassword).update("Server Key").digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey}:${serverKey}`;
}
