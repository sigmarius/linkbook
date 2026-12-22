import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Closes the server session term for one e2e user.
 * Live 30-day wait is out of scope: the issue expires `sessions.expires_at` in DB.
 */
export async function expireSessionsForEmail(email: string): Promise<void> {
  const repoRoot = path.resolve(__dirname, "..", "..");
  const sql = [
    "UPDATE sessions",
    "SET expires_at = NOW() - INTERVAL '1 hour'",
    `WHERE user_id = (SELECT id FROM users WHERE email = ${sqlLiteral(email)});`,
  ].join(" ");

  await execFileAsync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "db",
      "psql",
      "-U",
      "linkbook",
      "-d",
      "linkbook",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      sql,
    ],
    { cwd: repoRoot },
  );
}
