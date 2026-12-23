import { diffBundles, validateBundle, type FlagBundle } from "@lexkurion/edgeflag/core";
import { INVALID_JSON, isObject, lineOf, parseJson, type Finding, type Tool } from "../tool.ts";

/** Other products also use the name flags.json. Only EdgeFlag flags have a fallbackValue. */
function isEdgeFlagBundle(value: unknown): boolean {
  return (
    isObject(value) &&
    isObject(value.flags) &&
    Object.values(value.flags).some((flag) => isObject(flag) && "fallbackValue" in flag)
  );
}

export const edgeflag: Tool = {
  id: "edgeflag",
  checkName: "edgeflag",
  homepage: "https://github.com/LexKurion/edgeflag",
  matches: (path) => /(?:^|\/)flags\.json$/.test(path),
  async check(file) {
    const after = parseJson(file.text);
    const before = parseJson(await file.before());
    if (!isEdgeFlagBundle(after) && !isEdgeFlagBundle(before)) return null;
    if (after === undefined) return [INVALID_JSON];

    const { valid, errors } = validateBundle(after);
    if (!valid) {
      return errors.map((message): Finding => ({ line: 1, severity: "error", title: "Invalid flags", message }));
    }
    if (!validateBundle(before).valid) return [];
    return diffBundles(before as FlagBundle, after as FlagBundle).risks.map((risk) => ({
      line: lineOf(file.text, JSON.stringify(risk.flagKey)),
      severity: "warning",
      title: risk.code,
      message: risk.message,
    }));
  },
};
