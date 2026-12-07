export function validateGameCompletionPayload(body, nowMs = Date.now()) {
  const gameId = typeof body?.gameId === "string" ? body.gameId : "";
  const startedAt = typeof body?.startedAt === "string" ? body.startedAt : null;
  const results = Array.isArray(body?.results) ? body.results : [];
  const startedAtMs = startedAt ? Date.parse(startedAt) : NaN;
  if (!/^[0-9a-f-]{36}$/i.test(gameId) || !startedAt ||
      !Number.isFinite(startedAtMs) || startedAtMs > nowMs + 5 * 60 * 1000 ||
      startedAtMs < nowMs - 7 * 24 * 60 * 60 * 1000 ||
      results.length < 1 || results.length > 100) {
    return "Data hasil pertandingan tidak valid.";
  }
  const seen = new Set();
  const placements = new Set();
  for (const result of results) {
    if (!result || typeof result.playerCode !== "string" ||
        !/^[A-Z2-9]{8}$/.test(result.playerCode) ||
        !Number.isInteger(result.score) || result.score < 0 || result.score > 10000000 ||
        !Number.isInteger(result.placement) || result.placement < 1 || result.placement > results.length ||
        seen.has(result.playerCode) || placements.has(result.placement)) {
      return "Daftar skor pemain tidak valid.";
    }
    seen.add(result.playerCode);
    placements.add(result.placement);
  }
  if (placements.size !== results.length ||
      Array.from({ length: results.length }, (_, i) => i + 1).some(rank => !placements.has(rank))) {
    return "Peringkat pemain harus unik dan berurutan.";
  }
  return null;
}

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
  if (length > 40000) throw new Error("Ukuran data terlalu besar (maks. 40 KB).");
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

async function callSakelar(env, model, messages, maxTokens = 500) {
  const response = await fetch("https://api.sakelar.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "authorization": `Bearer ${env.SAKELAR_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ model, messages, max_tokens: Math.max(100, Math.min(2500, Number(maxTokens) || 500)) })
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
  return {
    content: content.trim(),
    model: data.model || model,
    usage: data.usage || null,
    finishReason: data?.choices?.[0]?.finish_reason || null,
    requestId: response.headers.get("x-request-id") || null
  };
}


function estimateSakelarCost(tokensIn, tokensOut, inputRate, outputRate) {
  return Math.ceil(((tokensIn * inputRate) + (tokensOut * outputRate)) / 1_000_000);
}
async function reserveAiBudget(env, amount) {
  const row = await env.DB.prepare(
    "UPDATE ai_budget SET reserved_idr = reserved_idr + ? WHERE id = 1 AND spent_idr + reserved_idr + ? <= limit_idr RETURNING id, limit_idr, spent_idr, reserved_idr"
  ).bind(amount, amount).first();
  return row || null;
}
async function settleAiBudget(env, reserved, actual) {
  await env.DB.prepare(
    "UPDATE ai_budget SET reserved_idr = MAX(0, reserved_idr - ?), spent_idr = spent_idr + ? WHERE id = 1"
  ).bind(reserved, actual).run();
}
async function releaseAiBudget(env, reserved) {
  await env.DB.prepare(
    "UPDATE ai_budget SET reserved_idr = MAX(0, reserved_idr - ?) WHERE id = 1"
  ).bind(reserved).run();
}


async function runScheduledAiExperiment(env, scheduledTime) {
  if (!env.DB || !env.SAKELAR_API_KEY || !env.AI_ADMIN_TOKEN) {
    console.error("AI experiment skipped: required bindings/secrets missing.");
    return;
  }

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS ai_experiment_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scheduled_time TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      task TEXT NOT NULL,
      architect TEXT,
      developer TEXT,
      reviewer TEXT,
      tester TEXT,
      total_charged_idr INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      completed_at TEXT
    )
  `).run();

  // Safety latch: this scheduled experiment is intentionally one-shot.
  // Any existing run (completed, stopped, or still running) blocks another paid run.
  const priorRun = await env.DB.prepare(
    "SELECT id FROM ai_experiment_runs LIMIT 1"
  ).first();
  if (priorRun) return;

  const runKey = new Date(scheduledTime).toISOString();
  const task = "Lakukan audit teknis menyeluruh terhadap proyek Quiz Arena. Fokus pada kualitas pengalaman Solo Arena, akurasi penjelasan jawaban, reliabilitas multiplayer, keamanan API, penyimpanan hasil, performa Android, aksesibilitas, dan peluang monetisasi yang tidak merusak pengalaman pemain. Hasil harus konkret, diprioritaskan, dan bisa ditindaklanjuti. Jangan mengklaim telah mengubah atau menjalankan kode.";
  const created = await env.DB.prepare(
    "INSERT OR IGNORE INTO ai_experiment_runs (scheduled_time, status, task) VALUES (?, 'running', ?)"
  ).bind(runKey, task).run();
  if (!created.meta?.changes) return;

  const roles = [
    ["architect", "SAKELAR_MODEL_ARCHITECT", "ARCHITECT", "Rancang prioritas perbaikan dan arsitektur solusi. Sertakan alasan, dampak, dan urutan implementasi."],
    ["developer", "SAKELAR_MODEL_DEVELOPER", "DEVELOPER", "Berdasarkan rancangan arsitek, buat proposal implementasi konkret. Sertakan file yang perlu diubah dan contoh patch/pseudocode yang akurat."],
    ["reviewer", "SAKELAR_MODEL_REVIEWER", "REVIEWER", "Tinjau rancangan dan proposal developer secara kritis. Temukan risiko, bug potensial, asumsi yang belum terbukti, dan perbaikan."],
    ["tester", "SAKELAR_MODEL_TESTER", "TESTER", "Buat rencana pengujian yang dapat direproduksi untuk memverifikasi solusi final. Sertakan kriteria lulus/gagal dan kasus tepi."]
  ];
  const outputs = {};
  let totalCharged = 0;
  let errorMessage = null;

  try {
    for (const [role, modelEnv, rateRole, instruction] of roles) {
      const model = env[modelEnv];
      const inputRateRaw = env[`SAKELAR_PRICE_${rateRole}_INPUT_IDR_PER_M`] ?? env[`SAKELAR_PRICE_${rateRole}_INPUT_IDR_PER_1M`];
      const outputRateRaw = env[`SAKELAR_PRICE_${rateRole}_OUTPUT_IDR_PER_M`] ?? env[`SAKELAR_PRICE_${rateRole}_OUTPUT_IDR_PER_1M`];
      const inputRate = Number(inputRateRaw);
      const outputRate = Number(outputRateRaw);
      if (!model || !Number.isFinite(inputRate) || !Number.isFinite(outputRate)) {
        throw new Error(`Konfigurasi model/tarif ${role} belum lengkap.`);
      }

      const prior = roles.slice(0, roles.findIndex(x => x[0] === role))
        .map(([r]) => `HASIL ${r.toUpperCase()}:\n${outputs[r] || ""}`).join("\n\n");
      const system = `Kamu adalah AI ${role}. ${instruction} Jawab dalam Bahasa Indonesia. Gunakan konteks proyek, jangan mengarang fakta file yang tidak tersedia, dan nyatakan asumsi secara eksplisit.`;
      const user = `TUGAS EKSPERIMEN: ${task}\n\nHASIL TAHAP SEBELUMNYA:\n${prior || "Belum ada."}\n\nBerikan hasil terbaikmu secara terstruktur.`;
      const estimatedInput = new TextEncoder().encode(system + user).length;
      const reserve = Math.max(1, estimateSakelarCost(estimatedInput, 500, inputRate, outputRate) * 2);
      const reservation = await reserveAiBudget(env, reserve);
      if (!reservation) throw new Error("Batas anggaran aplikasi tercapai; eksperimen dihentikan.");

      let result;
      try {
        result = await callSakelar(env, model, [
          { role: "system", content: system },
          { role: "user", content: user.slice(0, 7000) }
        ]);
      } catch (error) {
        await releaseAiBudget(env, reserve);
        throw error;
      }

      const actual = result.usage &&
        Number.isFinite(Number(result.usage.prompt_tokens)) &&
        Number.isFinite(Number(result.usage.completion_tokens))
          ? estimateSakelarCost(Number(result.usage.prompt_tokens), Number(result.usage.completion_tokens), inputRate, outputRate)
          : reserve;
      await settleAiBudget(env, reserve, actual);
      totalCharged += actual;
      outputs[role] = result.content;

      await env.DB.prepare(
        `UPDATE ai_experiment_runs SET ${role} = ?, total_charged_idr = ? WHERE scheduled_time = ?`
      ).bind(result.content, totalCharged, runKey).run();
    }

    await env.DB.prepare(
      "UPDATE ai_experiment_runs SET status = 'completed', completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE scheduled_time = ?"
    ).bind(runKey).run();
  } catch (error) {
    errorMessage = String(error).slice(0, 500);
    await env.DB.prepare(
      "UPDATE ai_experiment_runs SET status = 'stopped', error = ?, total_charged_idr = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE scheduled_time = ?"
    ).bind(errorMessage, totalCharged, runKey).run();
    console.error("AI experiment stopped:", errorMessage);
  }
}

async function handleApi(request, env) {
  if (!env.DB) return fail("Database belum dikonfigurasi.", 503);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;


  if (path.startsWith("/api/ai/experiment/share/") && method === "GET") {
    const shareToken = path.slice("/api/ai/experiment/share/".length);
    if (!/^[a-f0-9]{64}$/.test(shareToken)) return fail("Tautan berbagi tidak valid.", 404);
    try {
      const tokenHash = await sha256(shareToken);
      const share = await env.DB.prepare(
        "SELECT expires_at FROM ai_experiment_shares WHERE token_hash = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')"
      ).bind(tokenHash).first();
      if (!share) return fail("Tautan berbagi tidak ditemukan atau sudah kedaluwarsa.", 404);
      const run = await env.DB.prepare(
        "SELECT id, scheduled_time, status, task, architect, developer, reviewer, tester, total_charged_idr, error, created_at, completed_at FROM ai_experiment_runs ORDER BY id DESC LIMIT 1"
      ).first();
      const budget = await env.DB.prepare(
        "SELECT limit_idr, spent_idr, reserved_idr, MAX(0, limit_idr - spent_idr - reserved_idr) AS available_idr FROM ai_budget WHERE id = 1"
      ).first();
      return reply({ ok: true, run, budget, share_expires_at: share.expires_at });
    } catch (error) {
      console.error("AI experiment share read failed:", String(error));
      return fail("Hasil berbagi belum dapat dibaca.", 503);
    }
  }

  if (path === "/api/ai/experiment/share" && method === "POST") {
    const suppliedToken = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!env.AI_ADMIN_TOKEN || suppliedToken !== env.AI_ADMIN_TOKEN) return fail("Akses AI tidak diizinkan.", 401);
    try {
      await env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS ai_experiment_shares (
          token_hash TEXT PRIMARY KEY,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        )
      `).run();
      const token = randomHex(32);
      await env.DB.prepare(
        "INSERT INTO ai_experiment_shares (token_hash, expires_at) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 day'))"
      ).bind(await sha256(token)).run();
      return reply({ ok: true, url: `${url.origin}/api/ai/experiment/share/${token}`, expires_in_hours: 24 });
    } catch (error) {
      console.error("AI experiment share creation failed:", String(error));
      return fail("Gagal membuat tautan berbagi.", 503);
    }
  }

  if (path === "/api/ai/experiment/results" && method === "GET") {
    const suppliedToken = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!env.AI_ADMIN_TOKEN || suppliedToken !== env.AI_ADMIN_TOKEN) return fail("Akses AI tidak diizinkan.", 401);
    try {
      const rows = await env.DB.prepare(
        "SELECT id, scheduled_time, status, task, architect, developer, reviewer, tester, total_charged_idr, error, created_at, completed_at FROM ai_experiment_runs ORDER BY id DESC LIMIT 20"
      ).all();
      const budget = await env.DB.prepare(
        "SELECT limit_idr, spent_idr, reserved_idr, MAX(0, limit_idr - spent_idr - reserved_idr) AS available_idr FROM ai_budget WHERE id = 1"
      ).first();
      return reply({ ok: true, runs: rows.results || [], budget });
    } catch {
      return fail("Hasil eksperimen belum tersedia; jadwal pertama mungkin belum berjalan.", 503);
    }
  }

  if (path === "/api/ai/models" && method === "GET") {
    const suppliedToken = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!env.AI_ADMIN_TOKEN || suppliedToken !== env.AI_ADMIN_TOKEN) return fail("Akses AI tidak diizinkan.", 401);
    if (!env.SAKELAR_API_KEY) return fail("Kunci Sakelar belum dikonfigurasi.", 503);
    try {
      const response = await fetch("https://api.sakelar.ai/v1/models", {
        method: "GET",
        headers: { "authorization": `Bearer ${env.SAKELAR_API_KEY}` }
      });
      let data;
      try { data = await response.json(); }
      catch { throw new Error("Respons katalog model tidak valid."); }
      if (!response.ok) {
        console.error("Sakelar model catalogue status:", response.status);
        return fail("Katalog model Sakelar tidak dapat dibaca.", 502);
      }
      const models = Array.isArray(data?.data)
        ? data.data.filter(item => item && typeof item.id === "string").map(item => item.id)
        : [];
      return reply({ ok: true, count: models.length, models });
    } catch (error) {
      console.error("Sakelar model catalogue failed:", String(error));
      return fail("Gagal mengambil daftar model dari Sakelar.", 502);
    }
  }

  if (path === "/api/ai/budget" && method === "GET") {
    const suppliedToken = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!env.AI_ADMIN_TOKEN || suppliedToken !== env.AI_ADMIN_TOKEN) return fail("Akses AI tidak diizinkan.", 401);
    const budget = await env.DB.prepare(
      "SELECT limit_idr, spent_idr, reserved_idr, MAX(0, limit_idr - spent_idr - reserved_idr) AS available_idr FROM ai_budget WHERE id = 1"
    ).first();
    if (!budget) return fail("Ledger anggaran belum dibuat. Terapkan migrasi 0002_ai_budget.sql.", 503);
    return reply({ ok: true, budget });
  }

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
    if (!task || task.length > 2500 || context.length > 30000) {
      return fail("Tugas wajib diisi (maks. 2.500 karakter) dan konteks maksimal 30.000 karakter.");
    }
    const maxTokens = Number.isInteger(body.maxTokens) ? Math.max(100, Math.min(2500, body.maxTokens)) : 500;
    const systemByRole = {
      architect: "Kamu adalah AI software architect. Rancang solusi teknis yang sederhana, aman, dan kompatibel dengan proyek. Jangan mengklaim telah mengubah atau menguji kode.",
      developer: "Kamu adalah AI developer. Berikan patch atau kode yang tepat berdasarkan konteks. Jangan mengklaim perubahan sudah diterapkan.",
      reviewer: "Kamu adalah AI code reviewer. Cari bug, risiko keamanan, regresi, dan ketidaksesuaian. Prioritaskan temuan yang dapat dibuktikan.",
      tester: "Kamu adalah AI software tester. Susun skenario uji konkret, langkah reproduksi, hasil yang diharapkan, dan kriteria lulus/gagal. Jangan mengklaim tes telah dijalankan."
    };
    const userContent = context ? `KONTEKS PROYEK:\n${context}\n\nTUGAS:\n${task}` : task;
    // Accept both the canonical *_IDR_PER_M suffix and the earlier
    // dashboard setup's *_IDR_PER_1M suffix. Both mean rupiah per 1M tokens.
    function configuredRate(direction) {
      const prefix = `SAKELAR_PRICE_${role.toUpperCase()}_${direction.toUpperCase()}_IDR_PER_`;
      const raw = env[prefix + "M"] ?? env[prefix + "1M"];
      if (raw === undefined || raw === null || String(raw).trim() === "") return null;
      const value = Number(raw);
      return Number.isFinite(value) && value >= 0 ? value : null;
    }
    const inputRate = configuredRate("input");
    const outputRate = configuredRate("output");
    if (inputRate === null || outputRate === null) {
      return fail("Tarif model belum dikonfigurasi; permintaan berbayar diblokir.", 503);
    }
    // UTF-8 byte length is a conservative upper bound for text-token count.
    // Reserve for the complete submitted prompt and requested output cap,
    // then apply an additional 2x margin before allowing a paid upstream request.
    const estimatedInputTokens = new TextEncoder().encode(systemByRole[role] + userContent).length;
    const estimatedOutputTokens = maxTokens;
    const reserve = Math.max(1, estimateSakelarCost(estimatedInputTokens, estimatedOutputTokens, inputRate, outputRate) * 2);
    const budget = await reserveAiBudget(env, reserve);
    if (!budget) return fail("Anggaran AI Quiz Arena telah mencapai batas atau sedang terpakai.", 402);
    let result;
    try {
      result = await callSakelar(env, model, [
        { role: "system", content: systemByRole[role] },
        { role: "user", content: userContent }
      ], maxTokens);
    } catch (error) {
      await releaseAiBudget(env, reserve);
      console.error("Sakelar AI request failed:", String(error));
      return fail("Permintaan ke model AI gagal. Tidak ada jawaban yang dapat digunakan.", 502);
    }
    const usage = result.usage;
    const actualCost = usage && Number.isFinite(Number(usage.prompt_tokens)) && Number.isFinite(Number(usage.completion_tokens))
      ? estimateSakelarCost(Number(usage.prompt_tokens), Number(usage.completion_tokens), inputRate, outputRate)
      : reserve;
    try {
      await settleAiBudget(env, reserve, actualCost);
    } catch (error) {
      // Keep the reservation locked if accounting fails; never release a possibly spent amount.
      console.error("Sakelar AI budget settlement failed:", String(error));
      return fail("Jawaban diterima, tetapi pencatatan anggaran gagal. Reservasi dipertahankan untuk keamanan.", 503);
    }
    return reply({ ok: true, role, ...result, budget: { reservedIdr: reserve, chargedIdr: actualCost, usageReported: Boolean(usage) } });
  }

  if (path === "/api/games/complete" && method === "POST") {
    const host = await authenticatedPlayer(request, env);
    if (!host) return fail("Masuk ke profil pemain untuk menyimpan hasil pertandingan.", 401);
    const body = await readJson(request);
    const validationError = validateGameCompletionPayload(body);
    if (validationError) return fail(validationError);
    const gameId = body.gameId;
    const startedAt = body.startedAt;
    const results = body.results;
    const placeholders = results.map(() => "?").join(",");
    const found = await env.DB.prepare(
      `SELECT id, player_code FROM players WHERE is_active = 1 AND player_code IN (${placeholders})`
    ).bind(...results.map(x => x.playerCode)).all();
    const byCode = new Map((found.results || []).map(row => [row.player_code, row.id]));
    if (byCode.size !== results.length) return fail("Satu atau lebih profil pemain tidak ditemukan.");
    const statements = [
      env.DB.prepare(
        "INSERT INTO games (id, host_player_id, status, started_at, completed_at) VALUES (?, ?, 'completed', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
      ).bind(gameId, host.id, new Date(startedAt).toISOString()),
      ...results.map(result => env.DB.prepare(
        "INSERT INTO game_results (game_id, player_id, placement, score, is_winner) VALUES (?, ?, ?, ?, ?)"
      ).bind(gameId, byCode.get(result.playerCode), result.placement, result.score, result.placement === 1 ? 1 : 0))
    ];
    try {
      await env.DB.batch(statements);
      return reply({ ok: true, gameId, savedPlayers: results.length }, 201);
    } catch (error) {
      if (String(error).includes("UNIQUE")) return fail("Hasil pertandingan ini sudah pernah disimpan.", 409);
      console.error("Game result persistence failed:", String(error));
      return fail("Hasil pertandingan gagal disimpan.", 503);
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
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduledAiExperiment(env, controller.scheduledTime));
  },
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
