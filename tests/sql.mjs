import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
export const db = new PGlite();
await db.exec(
  "create role anon; create role authenticated; create role service_role;",
);
await db.exec(readFileSync("db/schema.sql", "utf8"));
export const rpc = async (p) =>
  (
    await db.query("select mission_rpc($1::jsonb) as answer", [
      JSON.stringify(p),
    ])
  ).rows[0].answer;
