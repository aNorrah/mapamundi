/**
 * Globe surface lighting: night lights, daylight, or the Earth as it is lit right now.
 *
 * One shader holds both NASA maps (Black Marble night lights, Blue Marble daylight) and blends
 * them by where the sun is. "now" puts the sun at its real position, so the line between day
 * and night (with a soft twilight band) sits where it does on Earth at this moment.
 */
import { ShaderMaterial, SRGBColorSpace, TextureLoader, Vector3, type Texture } from 'three';

export type Light = 'night' | 'now' | 'day';

/** The point on Earth where the sun is overhead (NOAA's solar position approximation). */
export function subsolarPoint(d = new Date()) {
  const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1);
  const g = (2 * Math.PI / 365) * ((d.getTime() - startOfYear) / 864e5); // fractional year, radians
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
  const lng = -(utcMinutes + eqTime - 720) / 4; // noon at Greenwich puts the sun over 0°
  return { lat: (decl * 180) / Math.PI, lng: ((lng + 540) % 360) - 180 };
}

const MODE = { night: 0, day: 1, now: 2 } as const;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vViewNormal;
  void main() {
    vUv = uv;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D nightMap;
  uniform sampler2D dayMap;
  uniform float hasDay;
  uniform vec3 sunDir;
  uniform float mode; // 0 night, 1 day, 2 now
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vViewNormal;
  void main() {
    vec3 night = texture2D(nightMap, vUv).rgb;
    vec3 day = hasDay > 0.5 ? texture2D(dayMap, vUv).rgb : night;
    // Gentle darkening towards the rim, so the globe keeps its depth without scene lights.
    float rim = 0.55 + 0.45 * clamp(vViewNormal.z, 0.0, 1.0);
    vec3 color;
    if (mode < 0.5) {
      color = night * rim;
    } else if (mode < 1.5) {
      color = day * rim;
    } else {
      float sun = dot(normalize(vWorldNormal), sunDir);  // 1 = sun overhead, 0 = on the horizon
      float lit = smoothstep(-0.1, 0.1, sun);            // twilight band about 6° either side
      vec3 sunlit = day * (0.35 + 0.65 * clamp(sun, 0.0, 1.0) + 0.25 * lit);
      color = mix(night, sunlit, lit) * rim;
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export function createDaylight(opts: {
  renderer: { capabilities: { maxTextureSize: number; getMaxAnisotropy(): number } };
  /** Turns a lat/lng into the globe's 3D coordinates, so the sun lines up with the map. */
  getCoords: (lat: number, lng: number, alt?: number) => { x: number; y: number; z: number };
  asset: (path: string) => string;
}) {
  const big = opts.renderer.capabilities.maxTextureSize >= 8192;
  const loader = new TextureLoader();
  const prep = (t: Texture) => {
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = opts.renderer.capabilities.getMaxAnisotropy();
    return t;
  };

  const material = new ShaderMaterial({
    uniforms: {
      nightMap: { value: null },
      dayMap: { value: null },
      hasDay: { value: 0 },
      sunDir: { value: new Vector3(1, 0, 0) },
      mode: { value: MODE.night },
    },
    vertexShader,
    fragmentShader,
  });

  /** Load a light 4K map first, then the sharp 8K one where the graphics card can take it. */
  const loadPair = (small: string, large: string, set: (t: Texture) => void) =>
    new Promise<void>(resolve => {
      loader.load(opts.asset(small), t => {
        set(prep(t));
        resolve();
        if (big) loader.load(opts.asset(large), t8 => set(prep(t8)));
      });
    });
  const setMap = (name: 'nightMap' | 'dayMap') => (t: Texture) => {
    (material.uniforms[name].value as Texture | null)?.dispose();
    material.uniforms[name].value = t;
    if (name === 'dayMap') material.uniforms.hasDay.value = 1;
  };

  const nightReady = loadPair('textures/earth-night.jpg', 'textures/earth-night-8k.jpg', setMap('nightMap'));
  let dayLoading: Promise<void> | null = null; // the daylight map only downloads when first needed

  const updateSun = () => {
    const s = subsolarPoint();
    const c = opts.getCoords(s.lat, s.lng, 0);
    (material.uniforms.sunDir.value as Vector3).set(c.x, c.y, c.z).normalize();
  };
  let timer: number | undefined;

  function setLight(light: Light) {
    material.uniforms.mode.value = MODE[light];
    if (light !== 'night') dayLoading ??= loadPair('textures/earth-day-4k.jpg', 'textures/earth-day-8k.jpg', setMap('dayMap'));
    clearInterval(timer);
    if (light === 'now') {
      updateSun();
      timer = window.setInterval(updateSun, 60_000); // the terminator moves 0.25° a minute
    }
  }

  return { material, nightReady, setLight };
}
