/**
 * One-off cleanup: remove chat rooms that were stored as if they were people.
 *
 * Before the bridge could report the member who spoke, the room id was used as
 * the sender. Mochi then wrote the group into `people`, so a group showed up in
 * the People list and shared one memory. New traffic no longer does that; this
 * removes what is already stored.
 *
 * Dry run by default:
 *
 *   npm run clean:rooms            # list what would go
 *   npm run clean:rooms -- --apply # delete it
 *
 * The rooms themselves are untouched: only `people` rows (and the messages
 * mis-attributed to a room) are removed.
 */
import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../src/db/index.ts";

const APPLY = process.argv.includes("--apply");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, "data"));

function isRoom(userId: string): boolean {
  return /@(im\.)?chatroom$/i.test(userId);
}

const db = await openDb({ url: process.env.DATABASE_URL, dataDir });
try {
  const rows = await db.all<{ bot_id: string; platform: string; user_id: string; display_name: string; message_count: number }>(
    `SELECT bot_id, platform, user_id, display_name, message_count FROM people`,
  );
  const rooms = rows.filter((r) => isRoom(r.user_id));
  if (!rooms.length) {
    console.log(`No rooms stored as people in ${db.label}.`);
  } else {
    console.log(`${rooms.length} room(s) stored as people in ${db.label}:`);
    for (const r of rooms) {
      console.log(`  ${r.bot_id} ${r.platform} ${r.user_id} (${r.display_name}, ${r.message_count} msgs)`);
    }
    if (APPLY) {
      for (const r of rooms) {
        const people = await db.run(`DELETE FROM people WHERE bot_id = ? AND platform = ? AND user_id = ?`, [r.bot_id, r.platform, r.user_id]);
        const messages = await db.run(`DELETE FROM messages WHERE bot_id = ? AND platform = ? AND user_id = ?`, [r.bot_id, r.platform, r.user_id]);
        console.log(`  removed ${r.user_id}: ${people.changes} person row(s), ${messages.changes} message row(s)`);
      }
    } else {
      console.log("Dry run. Re-run with `-- --apply` to delete these rows.");
    }
  }
} finally {
  await db.close();
}
