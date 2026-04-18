// Single source of truth for the noun registration order.
//
// Both `cli.ts` (runtime entry) and `_test-helpers.ts::buildFullProgram`
// (schema walker + meta-tests) iterate this array. Array order determines
// the `--help` grouping.
//
// When you add a new noun: (1) create `<noun>.ts` exporting `register()`,
// (2) add one line here. No other file needs an edit.

import type { Command } from "commander";

import * as authCmd from "./auth";
import * as tokenCmd from "./token";
import * as userCmd from "./user";
import * as serverCmd from "./server";
import * as channelCmd from "./channel";
import * as categoryCmd from "./category";
import * as messageCmd from "./message";
import * as inviteCmd from "./invite";
import * as fileCmd from "./file";
import * as roleCmd from "./role";
import * as dmCmd from "./dm";
import * as webhookCmd from "./webhook";
import * as eventsCmd from "./events";
import * as adminCmd from "./admin";
import * as agentCmd from "./agent";
import * as artifactCmd from "./artifact";
import * as threadCmd from "./thread";
import * as readStateCmd from "./read-state";
import * as devCmd from "./dev";
import * as doctorCmd from "./doctor";
import * as statusCmd from "./status";
import * as configCmd from "./config";
import * as completionCmd from "./completion";
import * as schemaCmd from "./schema";

interface CommandModule {
  register: (program: Command) => void;
}

export const NOUN_MODULES: readonly CommandModule[] = [
  authCmd,
  tokenCmd,
  userCmd,
  serverCmd,
  channelCmd,
  categoryCmd,
  messageCmd,
  inviteCmd,
  fileCmd,
  roleCmd,
  dmCmd,
  webhookCmd,
  eventsCmd,
  adminCmd,
  agentCmd,
  artifactCmd,
  threadCmd,
  readStateCmd,
  devCmd,
  doctorCmd,
  statusCmd,
  configCmd,
  completionCmd,
  schemaCmd,
];

export function registerAllNouns(program: Command): void {
  for (const mod of NOUN_MODULES) mod.register(program);
}
