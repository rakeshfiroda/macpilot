/**
 * Scene rules shared by the phone (before saving) and mirrored on the Mac (authoritative):
 * a scene is 1–12 steps; each step is an allowed command whose payload passes that command's
 * own schema, or a wait of 1–30 s (at most 60 s in total); sleep and display-off end a scene.
 */
import { COMMAND_CATALOG, PAYLOAD_VALIDATORS, type RiskLevel } from './generated/catalog';
import type { AutomationSaveScenePayload, CommandType } from './generated/types';

type SavedScene = AutomationSaveScenePayload['scene'];
export type SceneStep = SavedScene['steps'][number];
/** A scene being edited: steps as a plain array (the schema requires at least one). */
export type Scene = Omit<SavedScene, 'steps'> & { steps: SceneStep[] };
export type StepType = SceneStep['type'];

export const WAIT_STEP = 'automation.wait' as const;
export const TERMINAL_STEPS: readonly StepType[] = ['system.sleep', 'display.sleep'];
export const MAX_TOTAL_WAIT_SECONDS = 60;

export function waitSeconds(step: SceneStep): number | null {
  if (step.type !== WAIT_STEP) return null;
  const p = step.payload as Record<string, unknown>;
  const s = p.seconds;
  if (Object.keys(p).length !== 1 || typeof s !== 'number' || !Number.isInteger(s)) return null;
  return s >= 1 && s <= 30 ? s : null;
}

/** Problems that make the Mac refuse the scene (empty when valid). */
export function sceneProblems(scene: Scene): string[] {
  const out: string[] = [];
  let waited = 0;
  scene.steps.forEach((step, i) => {
    const n = i + 1;
    if (step.type === WAIT_STEP) {
      const s = waitSeconds(step);
      if (s === null) out.push(`Step ${n}: wait 1 to 30 seconds.`);
      else waited += s;
      return;
    }
    const validate = PAYLOAD_VALIDATORS[step.type as CommandType] as
      ((v: unknown) => boolean) | undefined;
    if (!validate || !validate(step.payload)) out.push(`Step ${n}: settings are not valid.`);
    if (TERMINAL_STEPS.includes(step.type) && i !== scene.steps.length - 1)
      out.push(`Step ${n}: sleep must be the last step.`);
  });
  if (waited > MAX_TOTAL_WAIT_SECONDS) out.push('Waits add up to more than 60 seconds.');
  return out;
}

const ORDER: RiskLevel[] = ['low', 'moderate', 'high', 'sensitive'];

/** The highest risk of any step (waits are low). High-risk scenes need a confirmation. */
export function sceneRisk(scene: Pick<Scene, 'steps'>): RiskLevel {
  let max = 0;
  for (const s of scene.steps) {
    if (s.type === WAIT_STEP) continue;
    const r = COMMAND_CATALOG[s.type as CommandType]?.risk ?? 'high';
    max = Math.max(max, ORDER.indexOf(r));
  }
  return ORDER[max]!;
}

export const needsConfirmation = (scene: Pick<Scene, 'steps'>) =>
  ORDER.indexOf(sceneRisk(scene)) >= ORDER.indexOf('high');
