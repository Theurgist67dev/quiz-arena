const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const AVATARS = new Set(Array.from({ length: 12 }, (_, i) => `avatar-${String(i + 1).padStart(2, "0")}`));
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
function fail(message, status = 400) {
  return reply({ ok: false, error: message }, status);
}
async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function randomHex(bytes = 24) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return [...data].map(x => x.toString(16).padStart(2, "0")).join("");
}
function randomCode(length = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map(x => CODE_CHARS[x % CODE_CHARS.length]).join("");
}
async function readJson(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 4096) throw new Error("Ukuran data terlalu besar.");
  try { return await request.json(); }
  catch { throw new Error("Format permintaan tidak valid."); }
}
function cleanName(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 20) : "";
}
function avatar(value) {
  return AVATARS.has(value) ? value : "avatar-01";
}
async function authenticatedPlayer(request, env) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 200) return null;
  const tokenHash = await sha256(token);
  return env.DB.prepare(
    "SELECT id, player_code, display_name, avatar_key FROM players WHERE auth_token_hash = ? AND is_active = 1"
  ).bind(tokenHash).first();
}

async function handleApi(request, env) {
  if (!env.DB) return fail("Database belum dikonfigurasi.", 503);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/profile/register" && method === "POST") {
    const body = await readJson(request);
    const name = cleanName(body.name);
    if (!name) return fail("Nama pemain wajib diisi (1–20 karakter).");
    const accessToken = randomHex(32);
    const recoveryCode = randomHex(16).toUpperCase();
    const id = crypto.randomUUID();
    let playerCode = "";
    let inserted = false;
    for (let attempt = 0; attempt < 5 && !inserted; attempt++) {
      playerCode = randomCode(8);
      try {
        await env.DB.prepare(
          "INSERT INTO players (id, player_code, display_name, avatar_key, recovery_hash, auth_token_hash) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(id, playerCode, name, avatar(body.avatar), await sha256(recoveryCode), await sha256(accessToken)).run();
        inserted = true;
      } catch (error) {
        if (!String(error).includes("UNIQUE")) throw error;
      }
    }
    if (!inserted) return fail("Gagal membuat ID pemain. Coba lagi.", 503);
    return reply({
      ok: true,
      profile: { id, playerCode, name, avatar: avatar(body.avatar), gamesPlayed: 0, wins: 0, winRate: 0 },
      accessToken,
      recoveryCode
    }, 201);
  }

  if (path === "/api/profile/recover" && method === "POST") {
    const body = await readJson(request);
    const playerCode = typeof body.playerCode === "string" ? body.playerCode.trim().toUpperCase() : "";
    const recoveryCode = typeof body.recoveryCode === "string" ? body.recoveryCode.trim().toUpperCase() : "";
    if (!/^[A-Z2-9]{8}$/.test(playerCode) || !/^[A-F0-9]{32}$/.test(recoveryCode)) {
      return fail("ID pemain atau kode pemulihan tidak valid.", 401);
    }
    const playerRow = await env.DB.prepare(
      "SELECT id, player_code, display_name, avatar_key, recovery_hash FROM players WHERE player_code = ? AND is_active = 1"
    ).bind(playerCode).first();
    if (!playerRow || playerRow.recovery_hash !== await sha256(recoveryCode)) return fail("ID atau kode pemulihan salah.", 401);
    const accessToken = randomHex(32);
    await env.DB.prepare("UPDATE players SET auth_token_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .bind(await sha256(accessToken), playerRow.id).run();
    const stats = await env.DB.prepare("SELECT games_played, wins, win_rate FROM player_stats WHERE player_id = ?").bind(playerRow.id).first();
    return reply({
      ok: true,
      profile: {
        id: playerRow.id, playerCode: playerRow.player_code, name: playerRow.display_name,
        avatar: playerRow.avatar_key, gamesPlayed: stats?.games_played || 0,
        wins: stats?.wins || 0, winRate: stats?.win_rate || 0
      },
      accessToken
    });
  }

  if (path === "/api/profile/me" && method === "GET") {
    const playerRow = await authenticatedPlayer(request, env);
    if (!playerRow) return fail("Sesi pemain tidak valid. Pulihkan akun dengan kode pemulihan.", 401);
    const stats = await env.DB.prepare("SELECT games_played, wins, win_rate, total_score FROM player_stats WHERE player_id = ?").bind(playerRow.id).first();
    return reply({
      ok: true,
      profile: {
        id: playerRow.id, playerCode: playerRow.player_code, name: playerRow.display_name,
        avatar: playerRow.avatar_key, gamesPlayed: stats?.games_played || 0,
        wins: stats?.wins || 0, winRate: stats?.win_rate || 0,
        totalScore: stats?.total_score || 0
      }
    });
  }

  if (path === "/api/profile/me" && method === "PATCH") {
    const playerRow = await authenticatedPlayer(request, env);
    if (!playerRow) return fail("Sesi pemain tidak valid.", 401);
    const body = await readJson(request);
    const name = cleanName(body.name);
    if (!name) return fail("Nama pemain wajib diisi (1–20 karakter).");
    const avatarKey = avatar(body.avatar);
    await env.DB.prepare("UPDATE players SET display_name = ?, avatar_key = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .bind(name, avatarKey, playerRow.id).run();
    return reply({ ok: true, profile: { id: playerRow.id, playerCode: playerRow.player_code, name, avatar: avatarKey } });
  }

  if (path === "/api/profile/public" && method === "GET") {
    const code = String(url.searchParams.get("code") || "").trim().toUpperCase();
    if (!/^[A-Z2-9]{8}$/.test(code)) return fail("ID pemain tidak valid.");
    const row = await env.DB.prepare(
      "SELECT player_code, display_name, avatar_key FROM players WHERE player_code = ? AND is_active = 1"
    ).bind(code).first();
    if (!row) return fail("Profil tidak ditemukan.", 404);
    const stats = await env.DB.prepare("SELECT games_played, wins, win_rate, total_score FROM player_stats WHERE player_code = ?").bind(code).first();
    return reply({ ok: true, profile: {
      playerCode: row.player_code, name: row.display_name, avatar: row.avatar_key,
      gamesPlayed: stats?.games_played || 0, wins: stats?.wins || 0,
      winRate: stats?.win_rate || 0, totalScore: stats?.total_score || 0
    }});
  }

  if (path === "/api/leaderboard" && method === "GET") {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
    const rows = await env.DB.prepare(
      "SELECT player_code, display_name, avatar_key, games_played, wins, win_rate, total_score FROM global_leaderboard LIMIT ?"
    ).bind(limit).all();
    return reply({ ok: true, players: rows.results || [] });
  }

  return fail("Endpoint tidak ditemukan.", 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method !== "GET" && request.method !== "POST" && request.method !== "PATCH") {
        return fail("Metode tidak diizinkan.", 405);
      }
      try { return await handleApi(request, env); }
      catch (error) {
        console.error("QUIZ ARENA API error:", error);
        return fail("Terjadi kesalahan server.", 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
