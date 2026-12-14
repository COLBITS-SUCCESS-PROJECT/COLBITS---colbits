/**
 * SPEC-CHAT §13.1 · Which devices a device question is about: Falcon, SMAC or both (DC-14).
 * Pure function over normalized text.
 */
import { hasRoot } from './chat-text';

export const DEVICE_KINDS = ['FALCON', 'SMAC'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];
/** What a question asks for: one kind, or both reported separately. */
export type DeviceSelection = DeviceKind | 'ALL';

export const FALCON_ROOTS = ['falcon'] as const;
export const SMAC_ROOTS = ['smac', 'transformador', 'trafo'] as const;
/** Words for any device (B7: "equipos instalados"). */
export const GENERIC_DEVICE_ROOTS = ['dispositiv', 'equipo'] as const;

/** Every root that makes a device question (rule group DISPOSITIVO of table 4.2). */
export const DEVICE_ROOTS: readonly string[] = [
  ...FALCON_ROOTS,
  ...SMAC_ROOTS,
  ...GENERIC_DEVICE_ROOTS,
];

/** `text` must already be normalized (normalize()). */
export function resolveDevice(text: string): DeviceSelection {
  const falcon = FALCON_ROOTS.some((root) => hasRoot(text, root));
  const smac = SMAC_ROOTS.some((root) => hasRoot(text, root));
  if (falcon && !smac) return 'FALCON';
  if (smac && !falcon) return 'SMAC';
  return 'ALL';
}

export function kindsOf(selection: DeviceSelection): DeviceKind[] {
  return selection === 'ALL' ? [...DEVICE_KINDS] : [selection];
}
