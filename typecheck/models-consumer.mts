// Compile-only: tsc reads this file against the real lib/models.js and never runs it. Each @ts-expect-error
// fails the check if the line below it stops being an error, so a contract widened to accept the bad value is caught.
import type defaults from '../models.default.json';
import { familyNote, loadRegistry, resolveModel, resolveName, tracks } from '../lib/models.js';
import type { LoadedRegistry, Registry, Resolution, UserFamily } from '../lib/models.js';

type NotAny<T> = 0 extends 1 & T ? false : true;
type Holds<T extends true> = T;
export type ShippedMaps = Holds<typeof defaults extends Pick<Registry, 'models' | 'assist'> ? true : false>;
export type PublicTypesAreNotAny = [
  Holds<NotAny<ReturnType<typeof loadRegistry>>>,
  Holds<NotAny<LoadedRegistry['registry']>>,
  Holds<NotAny<Registry['models'][string]>>,
  Holds<NotAny<ReturnType<typeof resolveModel>>>,
  Holds<NotAny<Resolution['id']>>,
  Holds<NotAny<Resolution['error']>>,
  Holds<NotAny<ReturnType<typeof resolveName>>>,
  Holds<NotAny<UserFamily['id']>>,
];

export function idOrThrow(family: string): string {
  const r = resolveModel(family, { home: '/nonexistent' });
  if (r.error !== undefined) throw new Error(r.error);
  return r.id;
}

export function idOrReason(family: string): { id: string } | { reason: string } {
  const r = resolveModel(family);
  return r.error === undefined ? { id: r.id } : { reason: r.error };
}

export function registryFacts(): string[] {
  const loaded = loadRegistry();
  const source: string | null = loaded.source;
  const error: string | null = loaded.error;
  const familiesError: string | null = loaded.familiesError;
  const model: string | undefined = loaded.registry.models.demo;
  const tracked: boolean = tracks(loaded.registry, 'demo');
  const untracked: boolean = tracks({}, 'demo');
  const added: Array<[string, string, string | null, boolean]> = Object.entries(loaded.userFamilies)
    .map(([name, f]) => [name, f.id, f.addedAt, f.track]);
  const fromName: string | null = resolveName('demo', loaded.registry.models);
  return [source ?? '', error ?? '', familiesError ?? '', model ?? '', String(tracked), String(untracked), String(added.length),
    fromName ?? '', familyNote(loaded, 'demo'), familyNote(null, 'demo')];
}

const loaded = loadRegistry();
const resolution = resolveModel('demo');

// @ts-expect-error a registry value must be a string
resolveName('demo', { demo: 42 });

// @ts-expect-error a registry value must be a string
loaded.registry.models.demo = 42;

// @ts-expect-error id is unset when resolution failed
export const unchecked: string = resolution.id;
