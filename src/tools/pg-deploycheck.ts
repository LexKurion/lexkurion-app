import { analyzeSql, DEFAULT_MIGRATION_DIRS, scanExampleForSecrets } from "@lexkurion/pg-deploycheck";
import { isObject, parseJson, type ChangedFile, type Tool } from "../tool.ts";

/** Prisma and Drizzle write down which database they target. The rules only fit PostgreSQL. */
async function isOtherDatabase(file: ChangedFile): Promise<boolean> {
  if (file.path.startsWith("prisma/migrations/")) {
    const provider = /^\s*provider\s*=\s*"(\w+)"/m.exec((await file.read("prisma/migrations/migration_lock.toml")) ?? "");
    return provider !== null && provider[1] !== "postgresql";
  }
  if (file.path.startsWith("drizzle/")) {
    const journal = parseJson(await file.read("drizzle/meta/_journal.json"));
    return isObject(journal) && typeof journal.dialect === "string" && journal.dialect !== "postgresql";
  }
  return false;
}

export const pgDeploycheck: Tool = {
  id: "pg-deploycheck",
  checkName: "pg-deploycheck",
  homepage: "https://github.com/LexKurion/pg-deploycheck",
  matches: (path) =>
    path === ".env.example" ||
    (path.endsWith(".sql") && DEFAULT_MIGRATION_DIRS.some((dir) => path.startsWith(`${dir}/`))),
  async check(file) {
    const isEnv = file.path === ".env.example";
    if (!isEnv && (await isOtherDatabase(file))) return null;
    const report = isEnv ? scanExampleForSecrets(file.text, file.path) : analyzeSql(file.text, file.path);
    return report.findings.map((f) => ({
      line: f.line ?? 1,
      severity: f.severity,
      title: f.ruleId,
      message: f.hint ? `${f.message}\n${f.hint}` : f.message,
    }));
  },
};
