import type { Tool } from "../tool.ts";
import { deployguardAi } from "./deployguard-ai.ts";
import { edgeflag } from "./edgeflag.ts";
import { hookvault } from "./hookvault.ts";
import { mcpSafeproxy } from "./mcp-safeproxy.ts";
import { mcptrim } from "./mcptrim.ts";
import { pgDeploycheck } from "./pg-deploycheck.ts";
import { promptleak } from "./promptleak.ts";
import { skillcrate } from "./skillcrate.ts";
import { tracegate } from "./tracegate.ts";

/** Every tool the App runs. To add one, write its file in this folder and list it here. */
export const TOOLS: readonly Tool[] = [
  pgDeploycheck,
  mcpSafeproxy,
  edgeflag,
  hookvault,
  tracegate,
  promptleak,
  mcptrim,
  deployguardAi,
  skillcrate,
];
