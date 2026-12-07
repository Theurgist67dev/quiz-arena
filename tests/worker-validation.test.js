import test from "node:test";
import assert from "node:assert/strict";
import { validateGameCompletionPayload } from "../worker.js";

const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const valid = {
  gameId: "7f2c9b1a-6d4e-4a8b-9c2d-1e5f7a3b6c8d",
  startedAt: "2026-12-08T11:55:00.000Z",
  results: [
    { playerCode: "ABCDEFG2", score: 1200, placement: 1 },
    { playerCode: "HJKLMNP3", score: 900, placement: 2 }
  ]
};

test("accepts a complete, unique ranking", () => {
  assert.equal(validateGameCompletionPayload(valid, NOW), null);
});

test("rejects duplicate player codes", () => {
  const body = structuredClone(valid);
  body.results[1].playerCode = body.results[0].playerCode;
  assert.equal(validateGameCompletionPayload(body, NOW), "Daftar skor pemain tidak valid.");
});

test("rejects duplicate placements", () => {
  const body = structuredClone(valid);
  body.results[1].placement = 1;
  assert.equal(validateGameCompletionPayload(body, NOW), "Daftar skor pemain tidak valid.");
});

test("rejects missing rank positions", () => {
  const body = structuredClone(valid);
  body.results[1].placement = 3;
  assert.equal(validateGameCompletionPayload(body, NOW), "Peringkat pemain harus unik dan berurutan.");
});

test("rejects future match start times", () => {
  const body = structuredClone(valid);
  body.startedAt = "2026-12-08T13:00:00.000Z";
  assert.equal(validateGameCompletionPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects match records older than seven days", () => {
  const body = structuredClone(valid);
  body.startedAt = "2026-11-30T11:59:59.000Z";
  assert.equal(validateGameCompletionPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects scores outside the allowed range", () => {
  const body = structuredClone(valid);
  body.results[0].score = -1;
  assert.equal(validateGameCompletionPayload(body, NOW), "Daftar skor pemain tidak valid.");
});
