/**
 * Cores e luzes das superfícies (`shading`, `lightmodel`, `light`, `ambientlight`). São
 * aproximações do visual clássico, não os valores do Maple, que não são documentados.
 */
import type { Lighting, Shading } from './types';

export type Rgb = [number, number, number];

export const SHADINGS: readonly Shading[] = ['xyz', 'xy', 'z', 'zgrayscale', 'zhue', 'none'];

/** Matiz (0 a 1) em cor saturada. */
export function hue(h: number): Rgb {
  const channel = (n: number) => {
    const k = (n + h * 6) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [channel(5), channel(3), channel(1)];
}

/** Cor de um ponto, com x, y, z já levados de 0 a 1 dentro da caixa do gráfico. */
export function shade(shading: Shading, x: number, y: number, z: number): Rgb {
  const [u, v, w] = [x, y, z].map((t) => Math.max(0, Math.min(1, t)));
  switch (shading) {
    case 'xyz': return [u, v, w];
    case 'xy': return [u, v, 1 - (u + v) / 2];
    case 'z': return [w, 0.25, 1 - w];
    case 'zgrayscale': return [w, w, w];
    case 'zhue': return hue(0.75 * (1 - w)); // vermelho no alto, violeta embaixo
    case 'none': return [1, 1, 1];
  }
}

/** Uma luz: direção [phi, theta] em graus, como na opção `light`, e cor. */
export type Light = [number, number, number, number, number];

export interface LightSet {
  ambient: Rgb;
  lights: Light[];
}

const MODELS: Record<'light1' | 'light2' | 'light3' | 'light4', LightSet> = {
  light1: { ambient: [0.15, 0.15, 0.15], lights: [[60, 0, 0.8, 0.1, 0.1], [60, 90, 0.1, 0.7, 0.1], [10, 45, 0.15, 0.15, 0.7]] },
  light2: { ambient: [0.2, 0.2, 0.25], lights: [[45, 20, 0.9, 0.7, 0.4], [80, 130, 0.2, 0.35, 0.7]] },
  light3: { ambient: [0.3, 0.3, 0.3], lights: [[35, 25, 0.65, 0.65, 0.65], [75, 100, 0.25, 0.25, 0.25]] },
  light4: { ambient: [0.35, 0.35, 0.35], lights: [[50, 10, 0.55, 0.35, 0.55], [50, 80, 0.35, 0.55, 0.45]] },
};

/**
 * Luzes de um gráfico. `null`: o gráfico não pediu nada (iluminação padrão do desenho);
 * `'flat'`: `lightmodel=none` sem outras luzes, cores sem sombra.
 */
export function lightsOf({ lightmodel, lights, ambient }: Lighting): LightSet | 'flat' | null {
  if (lightmodel === undefined && !lights && !ambient) return null;
  const model = lightmodel && lightmodel !== 'none' ? MODELS[lightmodel] : undefined;
  if (!model && !lights && !ambient) return 'flat';
  return {
    ambient: ambient ?? model?.ambient ?? [0.3, 0.3, 0.3],
    lights: [...(model?.lights ?? []), ...(lights ?? [])],
  };
}
