import * as THREE from 'three';

/**
 * Unified Cinematic Post-Processing Shader Pass:
 * 1. Per-viewport radial speed Motion Blur (1P, 2P, and 3P split-screen aware)
 * 2. Subtle chromatic edge dispersion during Nitro overdrive
 * 3. Subtle Bokeh Depth of Field (razor-sharp hero car & apex road, soft distant horizon/mountains)
 * 4. Ambient occlusion edge vignette + filmic color grading (rich warm highlights / crisp cool shadows)
 * 5. Micro-dither anti-banding for velvety smooth sunset sky gradients!
 */
export const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uPlayerCount: { value: 1 },
    uBlurStrength: { value: [0, 0, 0] },
    uBlurCenter: {
      value: [
        new THREE.Vector2(0.5, 0.48),
        new THREE.Vector2(0.5, 0.48),
        new THREE.Vector2(0.5, 0.48),
      ],
    },
    uChromatic: { value: 0.0 },
    uDofStrength: { value: 0.45 }, // stronger on title/finish orbit, subtle while racing
    uWarmth: { value: 0.08 },      // golden hour warm tint vs cool alpine/twilight
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform int uPlayerCount;
    uniform float uBlurStrength[3];
    uniform vec2 uBlurCenter[3];
    uniform float uChromatic;
    uniform float uDofStrength;
    uniform float uWarmth;
    varying vec2 vUv;

    float dither(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    }

    void main() {
      int idx = 0;
      vec2 localUv = vUv;
      if (uPlayerCount == 2) {
        if (vUv.x < 0.5) {
          idx = 0;
          localUv.x = vUv.x * 2.0;
        } else {
          idx = 1;
          localUv.x = (vUv.x - 0.5) * 2.0;
        }
      } else if (uPlayerCount >= 3) {
        if (vUv.y >= 0.5) {
          localUv.y = (vUv.y - 0.5) * 2.0;
          if (vUv.x < 0.5) {
            idx = 0;
            localUv.x = vUv.x * 2.0;
          } else {
            idx = 1;
            localUv.x = (vUv.x - 0.5) * 2.0;
          }
        } else {
          idx = 2;
          localUv.y = vUv.y * 2.0;
        }
      }

      float mBlur = uBlurStrength[idx];
      vec2 center = uBlurCenter[idx];
      vec2 dir = vUv - center;
      float dist = length(dir);
      float radialMask = smoothstep(0.08, 0.52, dist);

      vec3 col = texture2D(tDiffuse, vUv).rgb;

      // 1. Speed Radial Motion Blur (keeps hero car center tack sharp)
      if (mBlur > 0.004) {
        vec2 stepUv = dir * mBlur * radialMask * 0.030;
        vec3 accum = col;
        const int SAMPLES = 7;
        for (int i = 1; i < SAMPLES; i++) {
          float t = float(i) / float(SAMPLES - 1);
          accum += texture2D(tDiffuse, clamp(vUv - stepUv * t, vec2(0.001), vec2(0.999))).rgb;
        }
        col = accum / float(SAMPLES);
      }

      // 2. Subtle Cinematic Depth of Field (golden-disc bokeh on distant upper sky/peaks & bottom lip)
      if (uDofStrength > 0.01) {
        float farBlur = smoothstep(0.62, 0.98, localUv.y);
        float nearBlur = smoothstep(0.11, 0.0, localUv.y) * 0.55;
        // Keep central racing lane completely crisp
        float centerProtect = smoothstep(0.06, 0.34, length(localUv - vec2(0.5, 0.42)));
        float dofAmt = max(farBlur, nearBlur) * uDofStrength * centerProtect;
        if (dofAmt > 0.015) {
          vec2 px = (1.0 / max(uResolution, vec2(1.0))) * (1.8 + dofAmt * 3.8);
          vec3 bokeh = col * 0.24;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2( px.x,  0.0), vec2(0.001), vec2(0.999))).rgb * 0.12;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2(-px.x,  0.0), vec2(0.001), vec2(0.999))).rgb * 0.12;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2( 0.0,  px.y), vec2(0.001), vec2(0.999))).rgb * 0.12;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2( 0.0, -px.y), vec2(0.001), vec2(0.999))).rgb * 0.12;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2( px.x,  px.y) * 0.72, vec2(0.001), vec2(0.999))).rgb * 0.07;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2(-px.x,  px.y) * 0.72, vec2(0.001), vec2(0.999))).rgb * 0.07;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2( px.x, -px.y) * 0.72, vec2(0.001), vec2(0.999))).rgb * 0.07;
          bokeh += texture2D(tDiffuse, clamp(vUv + vec2(-px.x, -px.y) * 0.72, vec2(0.001), vec2(0.999))).rgb * 0.07;
          col = mix(col, bokeh, clamp(dofAmt * 0.92, 0.0, 0.9));
        }
      }

      // 3. Subtle chromatic dispersion on overdrive boost
      if (uChromatic > 0.002 && radialMask > 0.1) {
        vec2 ca = dir * uChromatic * radialMask * 0.0048 * (0.45 + mBlur * 1.15);
        col.r = mix(col.r, texture2D(tDiffuse, clamp(vUv + ca, vec2(0.001), vec2(0.999))).r, 0.55);
        col.b = mix(col.b, texture2D(tDiffuse, clamp(vUv - ca, vec2(0.001), vec2(0.999))).b, 0.55);
      }

      // 4. Filmic micro-contrast & warm-highlight / cool-shadow split toning
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(-0.015, -0.004, 0.022);
      vec3 highTint = vec3(uWarmth * 0.55, uWarmth * 0.25, -uWarmth * 0.22);
      col += mix(shadowTint, highTint, smoothstep(0.18, 0.82, luma)) * 0.55;
      // Gentle S-curve richness strictly in [0,1] so HDR sun/moon/lights (>1.0) NEVER invert!
      vec3 c01 = clamp(col, 0.0, 1.0);
      vec3 cOver = max(col - 1.0, vec3(0.0));
      col = mix(c01, c01 * c01 * (3.0 - 2.0 * c01), 0.12) + cOver;

      // 5. Soft per-viewport cinematic edge vignette
      float vigDist = length((localUv - 0.5) * vec2(1.15, 1.05));
      float vig = 1.0 - smoothstep(0.55, 1.05, vigDist) * 0.18;
      col *= vig;

      // 6. Anti-banding micro-dither for buttery smooth sky gradients
      col += dither(gl_FragCoord.xy) * (1.2 / 255.0);

      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
};
