// → docs/spec/robot-town.md#the-lively-town

/** A row-by-column sheet of pictures the graphics card holds. */
export interface Held {
  readonly texture: WebGLTexture;
  readonly bytes: number;
}

/** What to draw: a part of a picture, and where its corners go, in the surface's own pixels. */
interface Quad {
  held: Held;
  /** Left, top, width and height of the part, each from 0 to 1. */
  part: readonly [number, number, number, number];
  /** Where the part's own (0, 0), (1, 0) and (0, 1) go: an origin and two edges. */
  origin: readonly [number, number];
  across: readonly [number, number];
  down: readonly [number, number];
  alpha: number;
}

const VERTEX = `attribute vec2 at, from; attribute float shown; uniform vec2 size; varying vec2 v; varying float a;
void main() { v = from; a = shown; vec2 p = at / size * 2. - 1.; gl_Position = vec4(p.x, -p.y, 0., 1.); }`;
const FRAGMENT = `precision mediump float; uniform sampler2D s; varying vec2 v; varying float a;
void main() { gl_FragColor = texture2D(s, v) * a; }`;

/** What each corner is given: where it goes, where in the picture it is from, and how solid it is. */
const CORNER = [
  ['at', 2],
  ['from', 2],
  ['shown', 1],
] as const;
const NUMBERS = 5;
/** The corners of a quad's two triangles, as parts of its two edges. */
const CORNERS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [0, 1],
  [1, 0],
  [1, 1],
] as const;
const MOST = 512;

const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;

/** One flat surface drawn by the graphics card, which holds every picture and only puts them somewhere. */
export class Surface {
  private readonly corners = new Float32Array(MOST * CORNERS.length * NUMBERS);
  private filled = 0;
  private holding: WebGLTexture | null = null;
  private readonly across: WebGLUniformLocation | null;

  private constructor(private readonly gl: WebGLRenderingContext) {
    const program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(kind);
      if (shader === null) continue;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, this.corners.byteLength, gl.DYNAMIC_DRAW);
    let offset = 0;
    for (const [name, numbers] of CORNER) {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, numbers, gl.FLOAT, false, NUMBERS * 4, offset);
      offset += numbers * 4;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.across = gl.getUniformLocation(program, 'size');
  }

  /** Null where there is no graphics card to draw it, which a processor would do slowly. */
  static on(canvas: HTMLCanvasElement): Surface | null {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: true,
    });
    if (gl === null) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const card: unknown = info === null ? '' : gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return SOFTWARE.test(String(card)) ? null : new Surface(gl);
  }

  get widest(): number {
    return Math.min(4096, Number(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)));
  }

  size(width: number, height: number): void {
    this.gl.viewport(0, 0, width, height);
    this.gl.uniform2f(this.across, width, height);
  }

  hold(picture: TexImageSource, width: number, height: number): Held {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    return { texture, bytes: width * height * 4 };
  }

  drop(held: Held): void {
    this.gl.deleteTexture(held.texture);
  }

  put({ held, part, origin, across, down, alpha }: Quad): void {
    if (held.texture !== this.holding || this.filled === this.corners.length) {
      this.flush();
      this.holding = held.texture;
    }
    const [left, top, width, height] = part;
    for (const [a, d] of CORNERS) {
      const x = origin[0] + across[0] * a + down[0] * d;
      const y = origin[1] + across[1] * a + down[1] * d;
      this.corners.set([x, y, left + width * a, top + height * d, alpha], this.filled);
      this.filled += NUMBERS;
    }
  }

  /** Draws what has been put since the last time. One picture after another of the same kind costs as much as one. */
  flush(): void {
    const { gl, filled } = this;
    if (filled === 0) return;
    gl.bindTexture(gl.TEXTURE_2D, this.holding);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.corners.subarray(0, filled));
    gl.drawArrays(gl.TRIANGLES, 0, filled / NUMBERS);
    this.filled = 0;
  }

  /** Gives the graphics card its memory back. */
  end(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
