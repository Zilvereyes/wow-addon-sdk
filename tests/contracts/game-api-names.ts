import { parseGameApiDump, readGameApiNames, toGameApiDeclarations, type GameApiName, type GameApiNames,
  type GameApiValueType } from '@wow-addon/game-api-names';
import type { GlobalDeclaration, GlobalKind } from '@wow-addon/global-registry';

const names: GameApiNames = parseGameApiDump('');
const again: GameApiNames = readGameApiNames(JSON.parse('{}') as unknown);
const schema: 1 = names.schemaVersion;
const version: string = names.game.version;
const build: string = names.game.build;
const interfaceNumber: number = names.game.interface;
const projectId: number = names.game.projectId;
const method: 'in-game-dump' = names.collected.method;
const dumpVersion: 1 = names.collected.dumpVersion;
const date: string = names.collected.date;
const first: GameApiName | undefined = names.names[0];
const type: GameApiValueType | undefined = first?.type;
const declarations: GlobalDeclaration[] = toGameApiDeclarations(again, 'names.json');
const kind: GlobalKind = 'game-api';
const all: GameApiValueType[] = ['function', 'table', 'string', 'number', 'boolean', 'userdata'];
// @ts-expect-error The list is readonly.
names.names.push({ name: 'X', type: 'table' });
// @ts-expect-error A name is readonly.
if (first) first.name = 'X';
// @ts-expect-error The game version is readonly.
names.game.build = '1';
// @ts-expect-error Only the listed Lua types are used.
const wrong: GameApiValueType = 'thread';
void [schema, version, build, interfaceNumber, projectId, method, dumpVersion, date, type, declarations, kind, all, wrong];
