import type { GlobalDeclaration } from '@wow-addon/global-registry';

/**
 * The Lua type of a name that the game provides.
 *
 * @beta
 */
export type GameApiValueType = 'function' | 'table' | 'string' | 'number' | 'boolean' | 'userdata';

/**
 * One name that the game provides. A name with one dot, such as `C_Timer.After`,
 * is a function in a global table.
 *
 * @beta
 */
export interface GameApiName {
  readonly name: string;
  readonly type: GameApiValueType;
}

/**
 * The names that one game build provided at login, as collected by the SDK's
 * dump AddOn. The interface number is what the game reported, not a value
 * taken from a TOC file.
 *
 * @beta
 */
export interface GameApiNames {
  readonly schemaVersion: 1;
  readonly game: {
    readonly version: string;
    readonly build: string;
    readonly interface: number;
    readonly projectId: number;
  };
  readonly collected: {
    readonly method: 'in-game-dump';
    readonly dumpVersion: 1;
    readonly date: string;
  };
  readonly names: readonly GameApiName[];
}

const TYPES: readonly string[] = ['function', 'table', 'string', 'number', 'boolean', 'userdata'];
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?$/u;
const VERSION = /^\d+\.\d+\.\d+$/u;
const BUILD = /^\d+$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

function fail(message: string): never {
  throw new TypeError(message);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], what: string): void {
  const own = Object.keys(value);
  if (own.length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) fail(`${what} must have exactly the fields ${keys.join(', ')}.`);
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Checks the names: valid, unique, and each member's table is listed as a table. */
function checkNames(names: readonly GameApiName[]): void {
  const types = new Map<string, string>();
  for (const { name, type } of names) {
    if (!NAME.test(name)) fail(`${JSON.stringify(name)} is not a valid name.`);
    if (!TYPES.includes(type)) fail(`${name} has an unknown type.`);
    if (types.has(name)) fail(`${name} is listed twice.`);
    types.set(name, type);
  }
  for (const { name, type } of names) {
    const dot = name.indexOf('.');
    if (dot < 0) continue;
    if (type !== 'function') fail(`${name} must be a function.`);
    if (types.get(name.slice(0, dot)) !== 'table') fail(`${name} needs ${name.slice(0, dot)} as a table.`);
  }
}

function build(game: GameApiNames['game'], date: string, names: readonly GameApiName[]): GameApiNames {
  if (!VERSION.test(game.version)) fail('The game version must look like 1.15.9.');
  if (!BUILD.test(game.build)) fail('The build must be a number in a string.');
  if (!integer(game.interface) || !integer(game.projectId)) fail('The interface number and project ID must be whole numbers.');
  if (!DATE.test(date)) fail('The date must look like 2026-12-09.');
  checkNames(names);
  return {
    schemaVersion: 1,
    game: { version: game.version, build: game.build, interface: game.interface, projectId: game.projectId },
    collected: { method: 'in-game-dump', dumpVersion: 1, date },
    names: names.map(({ name, type }) => ({ name, type })),
  };
}

/**
 * Reads the SavedVariables file that the SDK's dump AddOn wrote. The file must
 * have exactly the form the game writes, no other AddOn may have been loaded
 * when the dump ran, and every name must be valid. Only loaded AddOns can add
 * globals; an enabled load-on-demand AddOn that has not loaded is not counted. The names are sorted by code unit.
 *
 * @throws TypeError if the text is not such a file.
 * @beta
 */
export function parseGameApiDump(text: string): GameApiNames {
  if (typeof text !== 'string') fail('The dump must be a string.');
  const lines = text.split(/\r?\n/u).filter(line => line.trim() !== '');
  if (lines[0] !== 'SDKGameApiDumpDB = {' || lines.at(-1) !== '}') fail('The text is not a saved SDKGameApiDumpDB table.');
  const fields = new Map<string, string | number>();
  const names: GameApiName[] = [];
  let inNames = false, namesSeen = false;
  for (const line of lines.slice(1, -1)) {
    if (inNames) {
      if (line === '},') { inNames = false; continue; }
      const item = /^"([a-z]+) ([A-Za-z0-9_.]+)",(?: -- \[\d+\])?$/u.exec(line);
      if (!item) fail(`Unexpected line in the names: ${line.slice(0, 80)}`);
      names.push({ name: item[2]!, type: item[1] as GameApiValueType });
      continue;
    }
    if (line === '["names"] = {' && !namesSeen) { inNames = true; namesSeen = true; continue; }
    const field = /^\["([A-Za-z]+)"\] = (?:"([0-9.-]*)"|(\d+)),$/u.exec(line);
    if (!field || fields.has(field[1]!)) fail(`Unexpected line: ${line.slice(0, 80)}`);
    fields.set(field[1]!, field[2] ?? Number(field[3]));
  }
  if (inNames || !namesSeen) fail('The names list is missing or not closed.');
  const expected = ['dumpVersion', 'version', 'build', 'interface', 'projectId', 'date', 'otherAddOns'];
  if (fields.size !== expected.length || !expected.every(key => fields.has(key))) fail(`The dump must have exactly the fields ${expected.join(', ')} and names.`);
  if (fields.get('dumpVersion') !== 1) fail('Only dump version 1 is supported.');
  if (fields.get('otherAddOns') !== 0) fail('The dump must run with no other AddOns loaded.');
  const text_ = (key: string): string => { const value = fields.get(key); return typeof value === 'string' ? value : fail(`${key} must be a string.`); };
  const number_ = (key: string): number => { const value = fields.get(key); return typeof value === 'number' ? value : fail(`${key} must be a number.`); };
  names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return build({ version: text_('version'), build: text_('build'), interface: number_('interface'), projectId: number_('projectId') },
    text_('date'), names);
}

/**
 * Checks a value read from a JSON file made by {@link parseGameApiDump} and
 * returns a copy.
 *
 * @throws TypeError if a field is missing, extra or wrong.
 * @beta
 */
export function readGameApiNames(value: unknown): GameApiNames {
  if (!record(value)) fail('The game API names must be an object.');
  exactKeys(value, ['schemaVersion', 'game', 'collected', 'names'], 'The file');
  if (value.schemaVersion !== 1) fail('Only schema version 1 is supported.');
  const { game, collected, names } = value;
  if (!record(game)) fail('game must be an object.');
  exactKeys(game, ['version', 'build', 'interface', 'projectId'], 'game');
  if (!record(collected)) fail('collected must be an object.');
  exactKeys(collected, ['method', 'dumpVersion', 'date'], 'collected');
  if (collected.method !== 'in-game-dump' || collected.dumpVersion !== 1) fail('Only names from dump version 1 are supported.');
  if (!Array.isArray(names)) fail('names must be a list.');
  const copies = names.map((item: unknown) => {
    if (!record(item)) fail('Each name must be an object.');
    exactKeys(item, ['name', 'type'], 'Each name');
    if (typeof item.name !== 'string' || typeof item.type !== 'string') fail('Each name needs a name and a type.');
    return { name: item.name, type: item.type as GameApiValueType };
  });
  if (typeof game.version !== 'string' || typeof game.build !== 'string' || typeof collected.date !== 'string') fail('The version, build and date must be strings.');
  return build({ version: game.version, build: game.build, interface: game.interface as number, projectId: game.projectId as number },
    collected.date, copies);
}

/**
 * Returns one declaration for each top-level name, in list order. Members such
 * as `C_Timer.After` are not globals and get no declaration. The add-on ID is
 * `game@<version>.<build>`, so every declaration records the game build it
 * came from. All source positions point to the start of `file`.
 *
 * @throws TypeError if `names` is not valid or `file` is empty.
 * @beta
 */
export function toGameApiDeclarations(names: GameApiNames, file: string): GlobalDeclaration[] {
  if (typeof file !== 'string' || file === '') fail('The file label must be a non-empty string.');
  const checked = readGameApiNames(names);
  const addonId = `game@${checked.game.version}.${checked.game.build}`;
  return checked.names.filter(({ name }) => IDENTIFIER.test(name)).map(({ name }) => ({
    name, addonId, kind: 'game-api', activationState: 'unconditional',
    source: { file, range: { start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } },
  }));
}
