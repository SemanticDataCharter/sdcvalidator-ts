/**
 * ExceptionalValue recovery ("quarantine and tag"), as sdcvalidator's recover() does it: each value
 * with a semantic error keeps its value and gets an ExceptionalValue element beside it, once per
 * value; a value that already carries one is covered by it; an error that cannot be covered is
 * reported, never skipped; a structural error rejects the record.
 */
import type { SdcError } from './validate.js';
import { elementOf, STRUCTURAL_ELEMENTS } from './validate.js';
import type { Schema } from './schema.js';
import { childElements, clark, Document, Element, localOf, SDC4_NS } from './xml.js';

/** ISO 21090 codes and names, as the reference model and sdcvalidator define them. */
export const EXCEPTIONAL_VALUES: Record<string, string> = {
  INV: 'Invalid', OTH: 'Other', UNC: 'Unencoded', NI: 'No Information', NA: 'Not Applicable',
  UNK: 'Unknown', ASKU: 'Asked but Unknown', ASKR: 'Asked and Refused', NASK: 'Not Asked',
  NAV: 'Not Available', MSK: 'Masked', DER: 'Derived', PINF: 'Positive Infinity',
  NINF: 'Negative Infinity', TRC: 'Trace', QS: 'Sufficient Quantity',
};

const INSERT_AFTER = new Set(['label', 'act']);
const INSERT_BEFORE = new Set(['vtb', 'vte', 'tr', 'modified', 'latitude', 'longitude']);

export interface Recovery {
  /** The first failing element in the value. */
  path: string;
  /** Every failing element the ExceptionalValue covers, in document order (one value can fail in more than one element). */
  paths: string[];
  code: string;
  name: string;
  /** True if recovery inserted the ExceptionalValue; false if the record already carried one. */
  inserted: boolean;
}

export interface RecoveryResult {
  /** The recovered record (a copy; the source is never changed). */
  record: Document;
  recoveries: Recovery[];
  /** The errors no ExceptionalValue covers. */
  unrecoverable: SdcError[];
  ok: boolean;
}

export class StructuralValidationError extends Error {
  constructor(readonly errors: SdcError[]) {
    super(`${errors.length} structural error(s): ${errors.map((e) => e.path).join(', ')}`);
  }
}

/** Split a Clark path into its steps, keeping namespaces (which contain slashes) whole. */
function steps(path: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < path.length) {
    if (path[i] === '/') { i++; continue; }
    const start = i;
    if (path[i] === '{') i = path.indexOf('}', i);
    const next = path.indexOf('/', i);
    i = next < 0 ? path.length : next;
    out.push(path.slice(start, i));
  }
  return out;
}

/**
 * The element at a path. A step may carry a position index (`name[2]`, as sdcvalidator reports it);
 * a step without one must match exactly one child, so a path that does not name a single element
 * gives undefined rather than a guess.
 */
export function findByPath(root: Element, path: string): Element | undefined {
  let parts = steps(path);
  if (parts[0] === clark(root) || parts[0] === `${clark(root)}[1]`) parts = parts.slice(1);
  let current: Element | undefined = root;
  for (const part of parts) {
    const m = /^(.*)\[(\d+)\]$/.exec(part);
    const name = m ? m[1] : part;
    const matches: Element[] = childElements(current).filter((c) => clark(c) === name);
    if (m) current = matches[Number(m[2]) - 1];
    else current = matches.length === 1 ? matches[0] : undefined;
    if (!current) return undefined;
  }
  return current;
}

/** The element in `copy` at the same place `el` has in its own document. */
function counterpart(el: Element, copy: Element): Element | undefined {
  const chain: number[] = [];
  let node: Element = el;
  while (node.parentNode && node.parentNode.nodeType === 1) {
    const parent = node.parentNode as Element;
    chain.unshift(childElements(parent).indexOf(node));
    node = parent;
  }
  let current: Element | undefined = copy;
  for (const i of chain) current = current && childElements(current)[i];
  return current;
}

function insertionIndex(parent: Element): number {
  let index = 0;
  const kids = childElements(parent);
  for (let i = 0; i < kids.length; i++) {
    const local = kids[i].localName!;
    if (local in EXCEPTIONAL_VALUES) continue;
    if (INSERT_AFTER.has(local)) index = i + 1;
    else if (INSERT_BEFORE.has(local) || local.endsWith('-value') || local.endsWith('-units')) break;
  }
  return index;
}

/**
 * Recover a record. `errors` are the record's validation errors, in document order; `source` is
 * left unchanged. Every error is accounted for: covered by an ExceptionalValue (listed in a
 * recovery's `paths`) or listed in `unrecoverable`. A value that fails in more than one element gets
 * one ExceptionalValue that covers them all (INV when their codes differ).
 */
/**
 * Whether an element is the record (`dm-<id>`) or a cluster (`ms-<id>` whose type `mc-<id>` derives from
 * ClusterType). Neither content model has a place for an ExceptionalValue.
 */
function isContainer(element: Element, schema: Schema | undefined): boolean {
  const local = element.localName ?? '';
  if (local.startsWith('dm-')) return true;
  if (!local.startsWith('ms-') || !schema) return false;
  const ns = element.namespaceURI ?? '';
  const cluster = `{${ns}}ClusterType`;
  let name: string | undefined = `{${ns}}mc-${local.slice(3)}`;
  for (let depth = 0; name && depth < 64; depth++) {
    if (name === cluster) return true;
    let type;
    try {
      type = schema.typeByName(name);
    } catch {
      return false;
    }
    name = type.kind === 'complex' ? type.base : undefined;
  }
  return false;
}

export function recover(source: Document, errors: SdcError[], schema?: Schema): RecoveryResult {
  const structural = errors.filter((e) => e.tier === 'structural');
  if (structural.length) throw new StructuralValidationError(structural);
  const record = source.cloneNode(true) as Document;
  const root = record.documentElement!;
  const result: RecoveryResult = { record, recoveries: [], unrecoverable: [], ok: true };

  const groups = new Map<Element, SdcError[]>();
  for (const e of errors) {
    const known = elementOf.get(e);
    const target = known ? counterpart(known, root) : findByPath(root, e.path);
    const parent = target?.parentNode as Element | undefined;
    // An error whose parent is a cluster or the record (an assertion on a cluster that requires a member, say)
    // has nowhere an ExceptionalValue can stand, so it cannot be covered.
    if (e.ev === null || !parent || parent.nodeType !== 1 || STRUCTURAL_ELEMENTS.has(localOf(steps(e.path).at(-1)!))
        || isContainer(parent, schema)) {
      result.unrecoverable.push(e);
      continue;
    }
    const group = groups.get(parent);
    if (group) group.push(e);
    else groups.set(parent, [e]);
  }

  for (const [parent, group] of groups) {
    const paths = group.map((e) => e.path);
    const existing = childElements(parent).find((c) => c.localName! in EXCEPTIONAL_VALUES);
    if (existing) {
      const code = existing.localName!;
      result.recoveries.push({ path: paths[0], paths, code, name: EXCEPTIONAL_VALUES[code], inserted: false });
      continue;
    }
    const codes = new Set(group.map((e) => e.ev!));
    const code = codes.size === 1 ? group[0].ev! : 'INV';
    const ev = record.createElementNS(SDC4_NS, `sdc4:${code}`);
    ev.appendChild(record.createComment(` Validation error: ${group.map((e) => e.message).join('; ')} `));
    const evName = record.createElementNS(null, 'ev-name');
    evName.appendChild(record.createTextNode(EXCEPTIONAL_VALUES[code]));
    ev.appendChild(evName);
    const kids = childElements(parent);
    const at = insertionIndex(parent);
    if (at < kids.length) parent.insertBefore(ev, kids[at]);
    else parent.appendChild(ev);
    result.recoveries.push({ path: paths[0], paths, code, name: EXCEPTIONAL_VALUES[code], inserted: true });
  }

  // Every error is covered or reported. If the count ever disagrees, refuse the record rather than
  // return it as recovered.
  const accounted = new Set<SdcError>(result.unrecoverable);
  for (const g of groups.values()) for (const e of g) accounted.add(e);
  const missing = errors.filter((e) => !accounted.has(e));
  if (missing.length) {
    console.error(`sdcvalidator-ts: recovery accounted for ${errors.length - missing.length} of ${errors.length} errors; refusing the record`);
    result.unrecoverable.push(...missing);
  }
  result.ok = result.unrecoverable.length === 0;
  return result;
}
