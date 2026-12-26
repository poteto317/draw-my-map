/** @jest-environment node */
import { readFileSync } from "node:fs";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

jest.mock("node:fs", () => ({ readFileSync: jest.fn() }));

it.each([
  ["LF", "\n"],
  ["CRLF", "\r\n"],
])("%s の手順書から SQL フェンス内の表を作成する", (_, newline) => {
  jest.mocked(readFileSync).mockReturnValueOnce(
    ["```sql", "CREATE TABLE sample (id INTEGER);", "```"].join(newline),
  );
  const { db } = createSqliteShareD1(["sample"]);
  try {
    expect(db.prepare("SELECT id FROM sample").all()).toEqual([]);
  } finally {
    db.close();
  }
});
