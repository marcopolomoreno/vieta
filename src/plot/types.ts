/**
 * Estrutura de um gráfico já amostrado, independente de quem desenha. É montada no worker
 * (`plot/build.ts`), viaja pelo postMessage e é gravada no `.cws` junto com as saídas; por
 * isso é só dado (números e strings), sem funções nem typed arrays.
 */

export type LineStyle = 'solid' | 'dot' | 'dash' | 'dashdot';
export type Symbol = 'point' | 'box' | 'cross' | 'circle' | 'diamond' | 'solidcircle' | 'solidbox' | 'soliddiamond' | 'asterisk';
export type Axes = 'normal' | 'boxed' | 'frame' | 'none';

/**
 * Como a curva foi amostrada, para reamostrá-la no zoom (`plot/sample.ts`). Só existe em memória:
 * não vai para o `.vws` (as expressões ficam na entrada da worksheet).
 */
export type CurveSource =
  | { kind: 'fn'; expr: string; v: string; range: Range; n: number; adaptive: boolean; discont: boolean; logx: boolean }
  | { kind: 'param'; x: string; y: string; v: string; range: Range };

/** Um traço: linha ligando os pontos, pontos soltos ou polígono preenchido. */
export interface Curve {
  style: 'line' | 'point' | 'polygon';
  /** x0, y0, x1, y1, ...; NaN separa trechos (descontinuidades, valores não reais). */
  xy: number[];
  color: string;
  /** Espessura no sentido do Maple 6 (0 = mais fina). */
  thickness: number;
  linestyle: LineStyle;
  symbol: Symbol;
  symbolsize: number;
  legend?: string;
  /** `filled=true`: área entre a curva e o eixo x preenchida. */
  filled?: boolean;
  /** Polígono: contorno preto (padrão) ou só o preenchimento (densityplot). */
  outline?: boolean;
  source?: CurveSource;
}

export interface Text2D {
  x: number;
  y: number;
  text: string;
  color: string;
  /** Alinhamento horizontal em relação ao ponto. */
  align: 'left' | 'center' | 'right';
  valign: 'above' | 'center' | 'below';
}

export type Range = [number, number];

export interface Plot2D {
  dim: 2;
  curves: Curve[];
  texts: Text2D[];
  /** Janela visível; ausente = ajustada aos dados. */
  view: { x?: Range; y?: Range };
  labels: [string, string];
  title?: string;
  axes: Axes;
  constrained: boolean;
  gridlines: boolean;
  /** Eixo em escala logarítmica (logplot, loglogplot). */
  log: { x: boolean; y: boolean };
}

export type Shading = 'xyz' | 'xy' | 'z' | 'zgrayscale' | 'zhue' | 'none';

/** Superfície amostrada numa grade nu × nv (pontos em ordem de linha). */
export interface Surface {
  nu: number;
  nv: number;
  /** x, y, z de cada nó; NaN = buraco. */
  xyz: number[];
  /** Cor fixa; ausente = cor do sombreamento. */
  color?: string;
  /**
   * Cor como função (`color = f(x, y)`): o matiz (0 a 1, como o `HUE` do Maple) de cada nó, na ordem
   * de `xyz`; NaN = sem cor própria. Vale mais que o sombreamento.
   */
  hue?: number[];
  /** Opção `shading`; ausente = cor pela altura (branca se o gráfico pede luzes). */
  shading?: Shading;
  /**
   * Malha solta (implicitplot3d): índices dos vértices de cada triângulo, de três em três.
   * Quando presente, `nu` e `nv` são 0 e `xyz` guarda os vértices.
   */
  tri?: number[];
  /** Linhas desenhadas sobre a malha: índices dos dois vértices, de dois em dois. */
  edges?: number[];
}

/** Opções de luz de um gráfico 3D (ver `plot/shading.ts`). */
export interface Lighting {
  lightmodel?: 'none' | 'light1' | 'light2' | 'light3' | 'light4';
  /** Cada luz: [phi, theta, r, g, b], como na opção `light`. */
  lights?: [number, number, number, number, number][];
  ambient?: [number, number, number];
}

export interface Line3D {
  xyz: number[];
  color: string;
  thickness: number;
  style: 'line' | 'point';
}

export type Style3D = 'patch' | 'patchnogrid' | 'wireframe' | 'hidden' | 'point' | 'contour' | 'patchcontour';

export interface Plot3D extends Lighting {
  dim: 3;
  surfaces: Surface[];
  lines: Line3D[];
  style: Style3D;
  axes: Axes;
  labels: [string, string, string];
  title?: string;
  /** Ângulos [theta, phi] em graus, como a opção `orientation` do Maple. */
  orientation: [number, number];
  constrained: boolean;
  view: { x?: Range; y?: Range; z?: Range };
}

export type PlotFrame = Plot2D | Plot3D;

/** Gráfico exibido: um quadro só, ou vários em sequência (animação). */
export interface PlotData {
  frames: PlotFrame[];
  /** Animação (`animate`, `display(..., insequence=true)`). */
  animated: boolean;
}
