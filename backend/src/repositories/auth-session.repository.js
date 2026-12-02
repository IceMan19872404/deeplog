const { pool, withTransaction } = require("../config/database");
const crypto = require("node:crypto");

function secretsMatch(first, second) {
  const left = Buffer.from(first || "");
  const right = Buffer.from(second || "");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

const userColumns = `
  u.id AS account_id, u.first_name, u.last_name, u.second_last_name, u.email,
  u.created_at AS account_created_at, u.updated_at AS account_updated_at
`;

async function familyIsActive(client, familyId) {
  const result = await client.query(
    "SELECT 1 FROM auth_sessions WHERE family_id = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1",
    [familyId]
  );
  return result.rowCount === 1;
}

async function create(session) {
  await pool.query(
    `INSERT INTO auth_sessions (
       id, family_id, user_id, token_hash, csrf_hash, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6)`,
    [session.id, session.familyId, session.userId, session.tokenHash, session.csrfHash, session.expiresAt]
  );
}

// A browser can present a token it has just rotated: a reload aborts the
// request before its new cookie is stored, the answer is lost with the network,
// or two tabs renew at once (TD-048).
const ROTATION_GRACE_SECONDS = 30;

// Exchanges a refresh session for `replacement` under a row lock. A session
// that was already rotated or revoked means the token was reused: the whole
// family is revoked (TD-026), unless it was rotated within the grace period
// and the family is still active (never after a logout).
async function rotate(currentTokenHash, csrfHash, replacement) {
  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT s.*, ${userColumns},
              s.replaced_by IS NOT NULL
                AND s.revoked_at > clock_timestamp() - make_interval(secs => ${ROTATION_GRACE_SECONDS})
                AS recently_rotated
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
        FOR UPDATE OF s`,
      [currentTokenHash]
    );
    const session = result.rows[0];

    if (!session || !secretsMatch(session.csrf_hash, csrfHash)) {
      return { status: "invalid" };
    }
    const inGrace = session.recently_rotated && await familyIsActive(client, session.family_id);
    if ((session.revoked_at || session.replaced_by) && !inGrace) {
      await client.query(
        "UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, NOW()) WHERE family_id = $1",
        [session.family_id]
      );
      return { status: "reused" };
    }
    if (new Date(session.expires_at) <= new Date()) {
      await client.query("UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1", [session.id]);
      return { status: "expired" };
    }

    await client.query(
      `INSERT INTO auth_sessions (
         id, family_id, user_id, token_hash, csrf_hash, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [replacement.id, session.family_id, session.user_id, replacement.tokenHash, replacement.csrfHash, replacement.expiresAt]
    );
    // In grace the first rotation stays on record, so the period never extends.
    if (!inGrace) {
      await client.query(
        `UPDATE auth_sessions
            SET revoked_at = clock_timestamp(), replaced_by = $1, last_used_at = NOW()
          WHERE id = $2`,
        [replacement.id, session.id]
      );
    }
    return {
      status: "rotated",
      session,
      user: {
        id: session.account_id,
        first_name: session.first_name,
        last_name: session.last_name,
        second_last_name: session.second_last_name,
        email: session.email,
        created_at: session.account_created_at,
        updated_at: session.account_updated_at
      }
    };
  });
}

async function revokeFamily(tokenHash, csrfHash) {
  const result = await pool.query(
    `UPDATE auth_sessions
        SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE family_id = (
        SELECT family_id FROM auth_sessions
         WHERE token_hash = $1 AND csrf_hash = $2
      )`,
    [tokenHash, csrfHash]
  );
  return result.rowCount > 0;
}

async function revokeAllForUser(userId) {
  await pool.query(
    "UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1",
    [userId]
  );
}

async function hasActiveFamily(userId, familyId) {
  const result = await pool.query(
    `SELECT 1 FROM auth_sessions
      WHERE user_id = $1 AND family_id = $2
        AND revoked_at IS NULL AND expires_at > NOW()
      LIMIT 1`,
    [userId, familyId]
  );
  return result.rowCount === 1;
}

module.exports = { create, rotate, revokeFamily, revokeAllForUser, hasActiveFamily };
