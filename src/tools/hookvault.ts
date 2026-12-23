import { validateHookVaultConfig } from "@lexkurion/hookvault/config";
import { INVALID_JSON, isObject, lineOf, parseJson, type Finding, type Tool } from "../tool.ts";

const PLACEHOLDER = /replace|change|example|placeholder|your|^<.*>$/i;

function committedSecrets(config: Record<string, unknown>): { where: string; value: string }[] {
  const secrets = [{ where: "adminToken", value: config.adminToken }];
  for (const [name, source] of Object.entries(isObject(config.sources) ? config.sources : {})) {
    if (isObject(source)) secrets.push({ where: `sources.${name}.secret`, value: source.secret });
  }
  return secrets.filter(
    (s): s is { where: string; value: string } =>
      typeof s.value === "string" && s.value.trim() !== "" && !PLACEHOLDER.test(s.value),
  );
}

export const hookvault: Tool = {
  id: "hookvault",
  checkName: "hookvault",
  homepage: "https://github.com/LexKurion/hookvault",
  matches: (path) => /(?:^|\/)hookvault\.json$/.test(path),
  check(file) {
    const config = parseJson(file.text);
    if (config === undefined) return [INVALID_JSON];
    const findings: Finding[] = [];
    try {
      validateHookVaultConfig(config);
    } catch (error) {
      findings.push({ line: 1, severity: "error", title: "Invalid config", message: (error as Error).message });
    }
    for (const { where, value } of isObject(config) ? committedSecrets(config) : []) {
      findings.push({
        line: lineOf(file.text, JSON.stringify(value)),
        severity: "error",
        title: "Secret in Git",
        message: `${where} looks like a real secret. Keep this file out of Git and replace the exposed secret.`,
      });
    }
    return findings;
  },
};
