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

async function callSakelar(env, model, messages) {
  const response = await fetch("https://api.sakelar.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "authorization": `Bearer ${env.SAKELAR_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ model, messages, max_tokens: 500 })
  });
  let data;
  try { data = await response.json(); }
  catch { throw new Error("Respons penyedia AI tidak valid."); }
  if (!response.ok) {
    console.error("Sakelar upstream status:", response.status);
    throw new Error("Penyedia AI sedang gagal memproses permintaan.");
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Model AI tidak mengembalikan jawaban.");
  }
  return { content: content.trim(), model: data.model || model, usage: data.usage || null };
}

function aiPrice(env, role, direction) {
  const key = `SAKELAR_PRICE_${role.toUpperCase()}_${direction.toUpperCase()}_IDR_PER_1M`;
  const value = Number(env[key]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function reserveAiBudget(env, amount) {
  const result = await env.DB.prepare(
    "UPDATE ai_budget SET reserved_idr = reserved_idr + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1 AND spent_idr + reserved_idr + ? <= limit_idr"
  ).bind(amount, amount).run();
  return Number(result?.meta?.changes || 0) === 1;
}

async function settleAiBudget(env, reserved, charged) {
  await env.DB.prepare(
    "UPDATE ai_budget SET reserved_idr = MAX(0, reserved_idr - ?), spent_idr = spent_idr + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
  ).bind(reserved, charged).run();
}

async function handleApi(request, env) {
  if (!env.DB) return fail("Database belum dikonfigurasi.", 503);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/ai/agent" && method === "POST") {
    const suppliedToken = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!env.AI_ADMIN_TOKEN || suppliedToken !== env.AI_ADMIN_TOKEN) return fail("Akses AI tidak diizinkan.", 401);
    if (!env.SAKELAR_API_KEY) return fail("Kunci Sakelar belum dikonfigurasi.", 503);

    const body = await readJson(request);
    const role = typeof body.role === "string" ? body.role.trim().toLowerCase() : "";
    const roleEnv = {
      architect: "SAKELAR_MODEL_ARCHITECT",
      developer: "SAKELAR_MODEL_DEVELOPER",
      reviewer: "SAKELAR_MODEL_REVIEWER",
      tester: "SAKELAR_MODEL_TESTER"
    };
    if (!Object.prototype.hasOwnProperty.call(roleEnv, role)) return fail("Peran harus architect, developer, reviewer, atau tester.");
    const model = env[roleEnv[role]];
    if (!model) return fail("Model untuk peran ini belum dikonfigurasi.", 503);

    const task = typeof body.task === "string" ? body.task.trim() : "";
    const context = typeof body.context === "string" ? body.context.trim() : "";
    if (!task || task.length > 2500 || context.length > 1000) {
      return fail("Tugas wajib diisi (maksimal 2.500 karakter) dan konteks maksimal 1.000 karakter.");
    }
    const systemByRole = {
      architect: "Kamu adalah AI software architect. Rancang solusi teknis yang sederhana, aman, dan kompatibel dengan proyek. Jangan mengklaim telah mengubah atau menguji kode.",
      developer: "Kamu adalah AI developer. Berikan patch atau kode yang tepat berdasarkan konteks. Jangan mengklaim perubahan sudah diterapkan.",
      reviewer: "Kamu adalah AI code reviewer. Cari bug, risiko keamanan, regresi, dan ketidaksesuaian. Prioritaskan temuan yang dapat dibuktikan.",
      tester: "Kamu adalah AI software tester. Susun skenario uji konkret, langkah reproduksi, hasil yang diharapkan, dan kriteria lulus/gagal. Jangan mengklaim tes telah dijalankan."
    };
    const userContent = context ? `KONTEKS PROYEK:\n${context}\n\nTUGAS:\n${task}` : task;
    const inputRate = aiPrice(env, role, "input");
    const outputRate = aiPrice(env, role, "output");
    if (inputRate === null || outputRate === null) {
      return fail("Tarif input/output untuk peran ini belum lengkap. Permintaan dihentikan demi keamanan anggaran.", 503);
    }

    // Reserve conservatively before the paid call. Character count is used as a
    // deliberately cautious input-token estimate; output is capped at 500 tokens.
    const inputCharCount = systemByRole[role].length + userContent.length;
    const reserveIdr = Math.max(1, Math.ceil(
      (inputCharCount * inputRate + 500 * outputRate) / 1_000_000
    ));
    let reserved = false;
    try {
      reserved = await reserveAiBudget(env, reserveIdr);
      if (!reserved) return fail("Batas anggaran AI telah tercapai. Tidak ada panggilan ke Sakelar yang dilakukan.", 429);

      const result = await callSakelar(env, model, [
        { role: "system", content: systemByRole[role] },
        { role: "user", content: userContent }
      ]);

      const promptTokens = Number(result.usage?.prompt_tokens ?? result.usage?.input_tokens);
      const completionTokens = Number(result.usage?.completion_tokens ?? result.usage?.output_tokens);
      const hasUsage = Number.isFinite(promptTokens) && promptTokens >= 0 &&
        Number.isFinite(completionTokens) && completionTokens >= 0;
      const chargedIdr = hasUsage
        ? Math.max(1, Math.ceil((promptTokens * inputRate + completionTokens * outputRate) / 1_000_000))
        : reserveIdr;
      // If settlement fails, leave the reservation in place rather than
      // accidentally releasing budget after a provider call has already cost money.
      reserved = false;
      await settleAiBudget(env, reserveIdr, chargedIdr);
      return reply({ ok: true, role, ...result, budget: {
        estimatedChargeIdr: chargedIdr,
        usageBased: hasUsage,
        reservedIdr: reserveIdr
      } });
    } catch (error) {
      if (reserved) {
        try { await settleAiBudget(env, reserveIdr, 0); }
        catch (settleError) { console.error("AI budget release failed:", String(settleError)); }
      }
      console.error("Sakelar AI request failed:", String(error));
      return fail("Permintaan ke model AI gagal. Reservasi anggaran dilepas jika memungkinkan.", 502);
    }
  }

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


  if (path === "/api/groups" && method === "GET") {
    const playerRow = await authenticatedPlayer(request, env);
    if (!playerRow) return fail("Sesi pemain tidak valid.", 401);
    const rows = await env.DB.prepare(
      "SELECT g.id, g.invite_code, g.name, g.owner_player_id, COUNT(gm.player_id) AS member_count FROM group_members mine JOIN groups g ON g.id = mine.group_id JOIN group_members gm ON gm.group_id = g.id WHERE mine.player_id = ? AND g.is_active = 1 GROUP BY g.id ORDER BY g.created_at DESC"
    ).bind(playerRow.id).all();
    return reply({ ok: true, groups: rows.results || [] });
  }

  if (path === "/api/groups" && method === "POST") {
    const playerRow = await authenticatedPlayer(request, env);
    if (!playerRow) return fail("Sesi pemain tidak valid.", 401);
    const body = await readJson(request);
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ").slice(0, 40) : "";
    if (!name) return fail("Nama grup wajib diisi (1–40 karakter).");
    const id = crypto.randomUUID();
    let inviteCode = "";
    let created = false;
    for (let i = 0; i < 5 && !created; i++) {
      inviteCode = randomCode(8);
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO groups (id, invite_code, name, owner_player_id) VALUES (?, ?, ?, ?)").bind(id, inviteCode, name, playerRow.id),
          env.DB.prepare("INSERT INTO group_members (group_id, player_id) VALUES (?, ?)").bind(id, playerRow.id)
        ]);
        created = true;
      } catch (error) {
        if (!String(error).includes("UNIQUE")) throw error;
      }
    }
    if (!created) return fail("Gagal membuat grup. Coba lagi.", 503);
    return reply({ ok: true, group: { id, inviteCode, name, memberCount: 1 } }, 201);
  }

  if (path === "/api/groups/join" && method === "POST") {
    const playerRow = await authenticatedPlayer(request, env);
    if (!playerRow) return fail("Sesi pemain tidak valid.", 401);
    const body = await readJson(request);
    const inviteCode = typeof body.inviteCode === "string" ? body.inviteCode.trim().toUpperCase() : "";
    if (!/^[A-Z2-9]{8}$/.test(inviteCode)) return fail("Kode undangan harus 8 karakter.");
    const group = await env.DB.prepare("SELECT id, name, invite_code FROM groups WHERE invite_code = ? AND is_active = 1").bind(inviteCode).first();
    if (!group) return fail("Grup tidak ditemukan.", 404);
    await env.DB.prepare("INSERT OR IGNORE INTO group_members (group_id, player_id) VALUES (?, ?)").bind(group.id, playerRow.id).run();
    return reply({ ok: true, group });
  }

  if (path === "/api/groups/leaderboard" && method === "GET") {
    const playerRow = await authenticatedPlayer(request, env);
    if (!playerRow) return fail("Sesi pemain tidak valid.", 401);
    const groupId = String(url.searchParams.get("groupId") || "");
    if (!groupId) return fail("Grup belum dipilih.");
    const membership = await env.DB.prepare("SELECT 1 AS member FROM group_members WHERE group_id = ? AND player_id = ?").bind(groupId, playerRow.id).first();
    if (!membership) return fail("Kamu bukan anggota grup ini.", 403);
    const rows = await env.DB.prepare(
      "SELECT ps.player_code, ps.display_name, ps.avatar_key, ps.games_played, ps.wins, ps.win_rate, ps.total_score FROM group_members gm JOIN player_stats ps ON ps.player_id = gm.player_id WHERE gm.group_id = ? ORDER BY ps.wins DESC, ps.win_rate DESC, ps.total_score DESC, ps.games_played ASC LIMIT 100"
    ).bind(groupId).all();
    return reply({ ok: true, players: rows.results || [] });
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
