import assert from "node:assert/strict";
import test from "node:test";
import { postgresScramVerifier } from "../scripts/db-move/scram.ts";

test("app role password uses the PostgreSQL SCRAM verifier format", () => {
  const salt = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
  assert.equal(
    postgresScramVerifier("rehearsal-password", salt),
    "SCRAM-SHA-256$4096:AAECAwQFBgcICQoLDA0ODw==$qXzs+ZrWvFZBWYKZjlL04wHiZnOmmcSeX0Lb1ePobKA=:aA8OSl+PNMN1oK56Fxn17G93gAg+HReDf7duS7YvvFk=",
  );
  assert.throws(() => postgresScramVerifier("non-ascii-é"), /encoding/);
});
