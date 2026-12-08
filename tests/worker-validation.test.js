import test from "node:test";
import assert from "node:assert/strict";
import { validatePlayerGameResultPayload } from "../worker.js";

const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const valid = {
  gameId: "7f2c9b1a-6d4e-4a8b-9c2d-1e5f7a3b6c8d",
  startedAt: "2026-12-08T11:55:00.000Z",
  total: 4,
  placement: 1,
  score: 1200
};

test("accepts one authenticated player's valid result", () => {
  assert.equal(validatePlayerGameResultPayload(valid, NOW), null);
});

test("rejects missing or invalid match identifiers", () => {
  const body = { ...valid, gameId: "not-a-uuid" };
  assert.equal(validatePlayerGameResultPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects future match start times", () => {
  const body = { ...valid, startedAt: "2026-12-08T13:00:00.000Z" };
  assert.equal(validatePlayerGameResultPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects match records older than seven days", () => {
  const body = { ...valid, startedAt: "2026-11-30T11:59:59.000Z" };
  assert.equal(validatePlayerGameResultPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects invalid total player counts", () => {
  const body = { ...valid, total: 0 };
  assert.equal(validatePlayerGameResultPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects placements outside the match", () => {
  const body = { ...valid, placement: 5 };
  assert.equal(validatePlayerGameResultPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});

test("rejects scores outside the allowed range", () => {
  const body = { ...valid, score: -1 };
  assert.equal(validatePlayerGameResultPayload(body, NOW), "Data hasil pertandingan tidak valid.");
});
