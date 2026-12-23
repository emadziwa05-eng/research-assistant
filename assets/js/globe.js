// A small WebGL globe. Day and night are placed by the real position of the sun, and it turns to each upcoming event.
import { h, button, ext, range } from "./util.js";

const PLACES = {
  Geneva: [46.2, 6.15], Munich: [48.14, 11.58], Nairobi: [-1.29, 36.82], "New York": [40.71, -74.0], Vienna: [48.21, 16.37], "The Hague": [52.08, 4.31], Stockholm: [59.33, 18.07], London: [51.51, -0.13], Paris: [48.86, 2.35], Brussels: [50.85, 4.35],
  Washington: [38.91, -77.04], Seoul: [37.57, 126.98], Tokyo: [35.68, 139.69], Beijing: [39.9, 116.41], Singapore: [1.35, 103.82], "New Delhi": [28.61, 77.21], "Addis Ababa": [9.03, 38.74], Harare: [-17.83, 31.05], Johannesburg: [-26.2, 28.05], Pretoria: [-25.75, 28.19], "Cape Town": [-33.92, 18.42],
  Accra: [5.6, -0.19], Abuja: [9.06, 7.49], Lagos: [6.52, 3.38], Kigali: [-1.94, 30.06], Cairo: [30.04, 31.24], Dubai: [25.2, 55.27], "Abu Dhabi": [24.45, 54.38], Doha: [25.29, 51.53], Istanbul: [41.01, 28.98], Berlin: [52.52, 13.4], Rome: [41.9, 12.5], Madrid: [40.42, -3.7], Lisbon: [38.72, -9.14], Oslo: [59.91, 10.75],
  Copenhagen: [55.68, 12.57], Helsinki: [60.17, 24.94], Tallinn: [59.44, 24.75], Warsaw: [52.23, 21.01], Prague: [50.08, 14.44], Amsterdam: [52.37, 4.9], Leiden: [52.16, 4.49], Ottawa: [45.42, -75.7], Toronto: [43.65, -79.38], Montreal: [45.5, -73.57], "Mexico City": [19.43, -99.13], Bogota: [4.71, -74.07], "San Jose": [9.93, -84.08],
  "Rio de Janeiro": [-22.91, -43.17], Brasilia: [-15.79, -47.88], "Buenos Aires": [-34.6, -58.38], Santiago: [-33.45, -70.67], Canberra: [-35.28, 149.13], Sydney: [-33.87, 151.21], Bangkok: [13.76, 100.5], Jakarta: [-6.21, 106.85], Manila: [14.6, 120.98], Kuala: [3.14, 101.69], Astana: [51.17, 71.43], Tbilisi: [41.72, 44.79],
};
const spotOf = (place) => PLACES[Object.keys(PLACES).find((name) => new RegExp(`\\b${name}\\b`, "i").test(place || ""))];

const VERTEX = "#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 centre;uniform float radius,lod;uniform mat3 view;uniform vec3 sun;uniform sampler2D dayMap,nightMap;out vec4 colour;
void main(){
  vec2 q=(gl_FragCoord.xy-centre)/radius;float r=length(q);float soft=1.5/radius;
  vec3 s=normalize(sun*view);
  vec3 total=vec3(0.);float alpha=0.;
  if(r<1.){
    vec3 n=vec3(q,sqrt(1.-r*r));vec3 w=view*n;
    vec2 uv=vec2(atan(w.x,w.z)/6.2831853+.5,asin(clamp(w.y,-1.,1.))/3.1415927+.5);
    vec3 day=textureLod(dayMap,uv,lod).rgb;vec3 night=textureLod(nightMap,uv,lod).rgb;
    float grey=dot(day,vec3(.3,.59,.11));day=mix(vec3(grey)*vec3(.66,.86,1.18),day,.42);
    float lit=dot(w,sun);float d=smoothstep(-.12,.32,lit);
    vec3 dusk=vec3(grey)*vec3(.20,.36,.66)+vec3(.012,.04,.10);vec3 surface=mix(dusk,day*(.62+.85*max(lit,0.)),d);
    float lamps=smoothstep(.30,.95,night.r);surface+=vec3(1.,.86,.60)*lamps*1.7*(1.-d);
    float sea=smoothstep(.02,.10,day.b-day.r);vec3 half_=normalize(s+vec3(0.,0.,1.));surface+=vec3(.55,.75,1.)*pow(max(dot(n,half_),0.),60.)*.45*sea*d;
    float rim=pow(1.-n.z,2.6);surface+=vec3(.22,.52,1.)*rim*(.28+.95*smoothstep(-.3,.5,dot(n,s)));
    alpha=1.-smoothstep(1.-soft,1.,r);total=surface*alpha;
  }
  if(r>=1.-soft){
    float side=.25+.75*smoothstep(-.5,.7,dot(normalize(vec3(q,0.)),s));float glow=exp(-(r-1.)*11.)*.62*side;
    total+=vec3(.25,.55,1.)*glow*(1.-alpha);alpha=max(alpha,glow*.9);
  }
  colour=vec4(total,alpha);
}`;

const rad = Math.PI / 180;
const onSphere = (lat, lon) => [Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad), Math.cos(lat * rad) * Math.cos(lon * rad)];
function sunNow(date = new Date()) {
  const dayOfYear = (date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  const b = (360 / 365.24) * (dayOfYear - 81) * rad;
  const equation = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + equation / 60;
  return onSphere(-23.44 * Math.cos((360 / 365.24) * (dayOfYear + 10) * rad), (12 - hours) * 15);
}
const axes = (lat, lon) => {
  const [a, b] = [lat * rad, lon * rad];
  return { right: [Math.cos(b), 0, -Math.sin(b)], up: [-Math.sin(a) * Math.sin(b), Math.cos(a), -Math.sin(a) * Math.cos(b)], front: [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)] };
};
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

function painter(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(shader)); return null; }
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "p");
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries(["centre", "radius", "lod", "view", "sun", "dayMap", "nightMap"].map((n) => [n, gl.getUniformLocation(program, n)]));
  const texture = async (slot, name) => {
    const image = new Image();
    image.src = `assets/img/${name}.webp`;
    await image.decode();
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  gl.uniform1i(at.dayMap, 0);
  gl.uniform1i(at.nightMap, 1);
  return {
    ready: Promise.all([texture(0, "earth-day"), texture(1, "earth-night")]),
    paint(size, radius, a, sun) {
      gl.viewport(0, 0, size, size);
      gl.uniform2f(at.centre, size / 2, size / 2);
      gl.uniform1f(at.radius, radius);
      gl.uniform1f(at.lod, Math.max(0, Math.log2(2048 / (radius * 2 * Math.PI))));
      gl.uniformMatrix3fv(at.view, false, [...a.right, ...a.up, ...a.front]);
      gl.uniform3fv(at.sun, sun);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    free: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}

export function globe(events) {
  const stops = events.map((e) => ({ ...e, spot: spotOf(e.place) })).filter((e) => e.spot);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const earth = h("canvas", { class: "earth", "aria-hidden": "true" });
  const marks = h("canvas", { class: "marks", "aria-hidden": "true" });
  const stage = h("div", { class: "globe" }, earth, marks);
  const caption = h("div", { class: "globe-caption" });
  const figure = h("figure", { class: "globe-box" }, stage, stops.length > 0 && caption);
  const paint = painter(earth);
  if (!paint) { stage.replaceChildren(h("img", { src: "assets/img/space-800.webp", alt: "" })); stage.classList.add("flat"); }

  let index = 0;
  let playing = !calm;
  let changed = performance.now();
  const at = { lat: 18, lon: stops[0] ? stops[0].spot[1] - 70 : -20 };
  let goal = null;
  const visit = (n) => {
    if (!stops.length) return;
    index = (n + stops.length) % stops.length;
    changed = performance.now();
    const e = stops[index];
    goal = { lat: e.spot[0] * 0.62, lon: e.spot[1] };
    if (calm) Object.assign(at, goal);
    caption.replaceChildren(h("p", { class: "when" }, range(e.start, e.end)), h("p", { class: "what" }, ext(e.link, e.title)), h("p", { class: "where" }, [e.place, e.check && "dates to be confirmed"].filter(Boolean).join(", ")),
      h("div", { class: "row" }, button("Previous", () => { playing = false; visit(index - 1); draw(); }, "ghost tiny"), button("Next", () => { playing = false; visit(index + 1); draw(); }, "ghost tiny"), !calm && button(playing ? "Pause" : "Play", (ev) => { playing = !playing; changed = performance.now(); ev.target.textContent = playing ? "Pause" : "Play"; }, "ghost tiny"), h("span", { class: "count" }, `Event ${index + 1} of ${stops.length}`)));
  };
  visit(0);

  const orbits = [{ tilt: 62, node: 20, size: 1.2, speed: 0.16, phase: 0 }, { tilt: 28, node: 130, size: 1.32, speed: -0.11, phase: 2 }, { tilt: 82, node: 250, size: 1.13, speed: 0.21, phase: 4 }];
  const orbitPoint = (o, t) => { const [c, s] = [Math.cos(t), Math.sin(t)]; const [i, n] = [o.tilt * rad, o.node * rad]; const [x, y, z] = [c, s * Math.sin(i), s * Math.cos(i)]; return [(x * Math.cos(n) + z * Math.sin(n)) * o.size, y * o.size, (-x * Math.sin(n) + z * Math.cos(n)) * o.size]; };

  let sun = sunNow();
  let sunAt = 0;
  function draw(now = performance.now()) {
    const css = stage.clientWidth;
    if (!css || !paint) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    const size = Math.round(css * scale);
    if (earth.width !== size) { for (const c of [earth, marks]) { c.width = size; c.height = size; } }
    if (now - sunAt > 60000) { sun = sunNow(); sunAt = now; }
    const radius = size * 0.365;
    const a = axes(at.lat, at.lon);
    paint.paint(size, radius, a, sun);
    const g = marks.getContext("2d");
    g.clearRect(0, 0, size, size);
    const project = (p) => ({ x: size / 2 + dot(p, a.right) * radius, y: size / 2 - dot(p, a.up) * radius, z: dot(p, a.front) });
    const hidden = (q) => q.z < 0 && Math.hypot(q.x - size / 2, q.y - size / 2) < radius;
    for (const o of orbits) {
      let previous = null;
      for (let k = 0; k <= 120; k += 1) {
        const q = project(orbitPoint(o, (k / 120) * Math.PI * 2));
        if (previous && !hidden(q) && !hidden(previous)) { g.strokeStyle = `rgba(156,195,238,${q.z > 0 ? 0.34 : 0.13})`; g.lineWidth = scale * 0.9; g.beginPath(); g.moveTo(previous.x, previous.y); g.lineTo(q.x, q.y); g.stroke(); }
        previous = q;
      }
      const q = project(orbitPoint(o, o.phase + (calm ? 0 : now / 1000) * o.speed));
      if (hidden(q)) continue;
      const s = scale * (q.z > 0 ? 3.6 : 2.6);
      g.save(); g.translate(q.x, q.y); g.rotate(o.node); g.fillStyle = "#fff"; g.fillRect(-s * 0.5, -s * 0.7, s, s * 1.4); g.fillStyle = "#9cc3ee"; g.fillRect(-s * 2.3, -s * 0.4, s * 1.5, s * 0.8); g.fillRect(s * 0.8, -s * 0.4, s * 1.5, s * 0.8); g.restore();
    }
    const seen = new Set();
    const current = stops[index];
    for (const e of [...stops].sort((x) => (x === current ? -1 : 1))) {
      const name = String(e.spot);
      if (seen.has(name)) continue;
      seen.add(name);
      const q = project(onSphere(...e.spot));
      if (q.z < 0.05) continue;
      const active = e === current;
      if (active) { const beat = calm ? 0.4 : (now / 1700) % 1; g.strokeStyle = `rgba(255,255,255,${0.9 * (1 - beat)})`; g.lineWidth = scale * 1.6; g.beginPath(); g.arc(q.x, q.y, scale * (6 + beat * 20), 0, 7); g.stroke(); }
      g.fillStyle = active ? "#fff" : "#9cc3ee";
      g.beginPath(); g.arc(q.x, q.y, scale * (active ? 5 : 3.2), 0, 7); g.fill();
      if (active) { g.font = `bold ${scale * 17}px "Times New Roman", serif`; g.shadowColor = "#061226"; g.shadowBlur = scale * 8; g.fillText(e.place.split(",")[0], q.x + scale * 18, q.y + scale * 21); g.shadowBlur = 0; }
    }
  }

  let last = 0;
  let onScreen = true;
  let drag = null;
  const loop = (now) => {
    if (!stage.isConnected) { paint?.free(); watcher.disconnect(); return; }
    if (onScreen && !document.hidden) {
      const step = Math.min((now - last) / 1000, 0.1);
      if (playing && !drag && now - changed > 7000) visit(index + 1);
      if (goal && !drag) {
        const ease = 1 - Math.exp(-step * 1.7);
        const turn = ((goal.lon - at.lon + 540) % 360) - 180;
        at.lon += turn * ease;
        at.lat += (goal.lat - at.lat) * ease;
        goal.lon += playing ? step * 1.4 : 0;
      }
      draw(now);
    }
    last = now;
    requestAnimationFrame(loop);
  };
  const watcher = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; });
  watcher.observe(stage);
  stage.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const pull = 180 / (stage.clientWidth * 1.1);
    at.lon -= (e.clientX - drag.x) * pull;
    at.lat = Math.max(-70, Math.min(70, at.lat + (e.clientY - drag.y) * pull));
    drag = { x: e.clientX, y: e.clientY };
    goal = null;
    changed = performance.now();
    if (calm) draw();
  });
  for (const end of ["pointerup", "pointercancel"]) stage.addEventListener(end, () => { drag = null; });
  paint?.ready.then(() => {
    stage.classList.add("on");
    if (calm) { requestAnimationFrame(() => draw()); new ResizeObserver(() => draw()).observe(stage); } else requestAnimationFrame(loop);
  }).catch(() => { stage.replaceChildren(h("img", { src: "assets/img/space-800.webp", alt: "" })); stage.classList.add("flat"); });
  return figure;
}
