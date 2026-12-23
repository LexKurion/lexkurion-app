import {
  diffTraceAgainstBaseline,
  evaluateTrace,
  validateSuiteConfig,
  validateTraceFile,
  type TraceFile,
  type TraceSuiteConfig,
} from "@lexkurion/tracegate";
import { INVALID_JSON, parseJson, type Finding, type Tool } from "../tool.ts";

const CONFIG = "tracegate.config.json";

function invalidConfig(config: unknown): Finding | undefined {
  try {
    validateSuiteConfig(config);
    return undefined;
  } catch (error) {
    return { line: 1, severity: "error", title: "Invalid config", message: (error as Error).message };
  }
}

export const tracegate: Tool = {
  id: "tracegate",
  checkName: "tracegate",
  homepage: "https://github.com/LexKurion/tracegate",
  matches: (path) => path === CONFIG || /^traces\/.+\.json$/.test(path),
  async check(file) {
    const data = parseJson(file.text);
    if (file.path === CONFIG) {
      if (data === undefined) return [INVALID_JSON];
      const problem = invalidConfig(data);
      return problem ? [problem] : [];
    }

    // Many projects have a "traces" folder. The config file tells that this one is TraceGate's.
    const configText = await file.read(CONFIG);
    if (configText === undefined) return null;
    if (data === undefined) return [INVALID_JSON];
    const { valid, errors } = validateTraceFile(data);
    if (!valid) return errors.map((message) => ({ line: 1, severity: "error", title: "Invalid trace", message }));

    const parsedConfig = parseJson(configText);
    if (parsedConfig === undefined || invalidConfig(parsedConfig)) {
      return [{ line: 1, severity: "error", title: "Invalid config", message: `${CONFIG} is not valid, so the rules were not checked.` }];
    }
    const config = parsedConfig as TraceSuiteConfig;
    const trace = data as TraceFile;
    const own = config.rules && Object.hasOwn(config.rules, trace.id) ? config.rules[trace.id] : undefined;
    const findings: Finding[] = evaluateTrace(trace, { ...config.defaults, ...own }, file.path).violations.map((v) => ({
      line: 1,
      severity: "error",
      title: v.rule,
      message: v.message,
    }));

    const before = parseJson(await file.before());
    if (validateTraceFile(before).valid) {
      for (const v of diffTraceAgainstBaseline(before as TraceFile, trace, config.diffThresholds).violations) {
        findings.push({ line: 1, severity: "warning", title: v.rule, message: `Compared with the base branch: ${v.message}` });
      }
    }
    return findings;
  },
};
