import * as THREE from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Sim } from "./sim";
import { BARRIER, CORK, COURSE, LINEUP, corkFrame, courseLine, courseRibbons, type RailPoint } from "./world";
import { RIDE, basis, meshX } from "./math";
import { previewPathPrefix } from "../lib/preview-path-prefix";

const GLASS = 0x1a140c;
const STEEL = 0xb7bec8;

export type Scene = {
  update: (sim: Sim, dt: number, phase: string) => void;
  resize: () => void;
  dispose: () => void;
};

export function createScene(canvas: HTMLCanvasElement): Scene {
	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: true,
		alpha: false,
		powerPreference: "high-performance"
	});
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.12;
	renderer.setClearColor(1709588, 1);
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFShadowMap;
	const scene = new THREE.Scene();
	scene.fog = new THREE.Fog(0x14110f, 70, 420);
	scene.background = new THREE.Color(0x07080c);
	const moonDir = new THREE.Vector3(-0.46, 0.74, 0.34).normalize();
	const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), new THREE.ShaderMaterial({
		side: THREE.BackSide,
		depthWrite: false,
		fog: false,
		uniforms: { uMoon: { value: moonDir } },
		vertexShader: "varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
		fragmentShader: [
			"varying vec3 vP;",
			"uniform vec3 uMoon;",
			"float hash(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }",
			"float noise(vec3 p){",
			"  vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f);",
			"  float n=mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),",
			"              mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);",
			"  return n;",
			"}",
			"float fbm(vec3 p){ float a=0.5; float s=0.0; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.05+11.7; a*=0.5; } return s; }",
			"void main(){",
			"  vec3 dir=normalize(vP);",
			"  float h=dir.y;",
			"  vec3 zen=vec3(0.012,0.015,0.024);",
			"  vec3 hor=vec3(0.09,0.055,0.038);",
			"  float air=exp(-max(h,-0.02)*7.5);",
			"  vec3 col=mix(zen,hor,clamp(air,0.0,1.0));",
			"  float airglow=exp(-pow((h-0.035)*26.0,2.0));",
			"  col+=vec3(0.015,0.045,0.032)*airglow;",
			"  vec3 pole=normalize(vec3(0.42,0.18,0.89));",
			"  float mw=exp(-pow(abs(dot(dir,pole))*6.2,2.0));",
			"  float dust=fbm(dir*9.0);",
			"  float lane=fbm(dir*22.0+4.0);",
			"  col+=vec3(0.09,0.10,0.14)*mw*dust*0.85;",
			"  col*=mix(1.0,0.55,mw*smoothstep(0.42,0.7,lane));",
			"  vec3 g=floor(dir*260.0);",
			"  vec3 f=fract(dir*260.0)-0.5;",
			"  float n=hash(g);",
			"  float star=smoothstep(0.06,0.0,length(f))*step(0.972,n);",
			"  star*=pow(fract(n*17.13),6.0);",
			"  vec3 tint=mix(vec3(0.72,0.82,1.0),vec3(1.0,0.86,0.68),hash(g+5.2));",
			"  col+=tint*star*(1.0-air*0.65);",
			"  float ang=dot(dir,normalize(uMoon));",
			"  float disc=smoothstep(0.9972,0.9984,ang);",
			"  vec3 mT=normalize(cross(uMoon,vec3(0.0,1.0,0.0)));",
			"  vec3 mB=cross(mT,normalize(uMoon));",
			"  vec2 uv=vec2(dot(dir,mT),dot(dir,mB))/0.062;",
			"  float r=length(uv);",
			"  float body=smoothstep(1.02,0.96,r);",
			"  float maria=fbm(vec3(uv*3.4,2.2));",
			"  float crater=smoothstep(0.72,0.95,fbm(vec3(uv*14.0,1.0)));",
			"  float term=smoothstep(-0.15,0.55,uv.x*0.85+0.15);",
			"  vec3 moonCol=mix(vec3(0.16,0.16,0.15),vec3(0.78,0.76,0.70),term);",
			"  moonCol*=mix(0.72,1.0,maria);",
			"  moonCol-=crater*0.08*term;",
			"  float limb=pow(clamp(1.0-r,0.0,1.0),0.35);",
			"  moonCol*=mix(0.45,1.0,limb);",
			"  float halo=exp(-pow(max(0.0,1.0-ang)*90.0,2.0))*0.18;",
			"  col+=moonCol*body+vec3(0.55,0.62,0.78)*halo*(1.0-body);",
			"  col=mix(col,hor,smoothstep(0.02,-0.08,h));",
			"  gl_FragColor=vec4(col,1.0);",
			"}"
		].join("\n")
	}));
	scene.add(sky);
	const hemi = new THREE.HemisphereLight(14016234, 3813928, .95);
	scene.add(hemi);
	const moon = new THREE.DirectionalLight(16774372, 1.85);
	moon.position.set(-30, 48, 24);
	moon.castShadow = true;
	moon.shadow.mapSize.set(1024, 1024);
	moon.shadow.camera.near = 4;
	moon.shadow.camera.far = 70;
	moon.shadow.camera.left = -18;
	moon.shadow.camera.right = 18;
	moon.shadow.camera.top = 18;
	moon.shadow.camera.bottom = -18;
	moon.shadow.bias = -4e-4;
	moon.shadow.normalBias = .045;
	scene.add(moon);
	scene.add(moon.target);
	const warm = new THREE.DirectionalLight(16763034, .28);
	warm.position.set(20, 14, -30);
	scene.add(warm);
	const pmrem = new THREE.PMREMGenerator(renderer);
	const envScene = new THREE.Scene();
	envScene.add(new THREE.HemisphereLight(12043478, 1840142, .8));
	const envKey = new THREE.DirectionalLight(16777215, 2.2);
	envKey.position.set(-4, 6, 3);
	envScene.add(envKey);
	const card = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), new THREE.MeshBasicMaterial({ color: 16766884 }));
	card.position.set(4, 2, -6);
	envScene.add(card);
	const card2 = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshBasicMaterial({ color: 10400972 }));
	card2.position.set(-5, 3, 4);
	card2.lookAt(0, 1, 0);
	envScene.add(card2);
	scene.environment = pmrem.fromScene(envScene, .04).texture;
	pmrem.dispose();
	const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 760), new THREE.MeshStandardMaterial({
		color: 2765116,
		roughness: .92,
		metalness: .02
	}));
	ground.rotation.x = -Math.PI / 2;
	ground.position.set(0, 0, -190);
	scene.add(ground);
	const asphalt = asphaltTexture();
	const strip = new THREE.Mesh(new THREE.PlaneGeometry(16, 680), new THREE.MeshStandardMaterial({
		map: asphalt,
		color: 16777215,
		roughness: .88,
		metalness: .06
	}));
	strip.rotation.x = -Math.PI / 2;
	strip.position.set(0, .012, -170);
	scene.add(strip);
	const pad = new THREE.Mesh(new THREE.CircleGeometry(28, 48), new THREE.MeshStandardMaterial({
		color: 4871011,
		roughness: .8,
		metalness: .08
	}));
	pad.rotation.x = -Math.PI / 2;
	pad.position.set(0, .02, 40);
	scene.add(pad);
	addStrip(scene);
	addCork(scene);
	addHotWheels(scene);
	addGantry(scene);
	addLineup(scene);
	addBarriers(scene);
	addSetDressing(scene);
	const car = buildCar();
	scene.add(car.group);
	const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.7, 20), new THREE.MeshBasicMaterial({
		color: 0,
		transparent: true,
		opacity: .18,
		depthWrite: false
	}));
	shadow.rotation.x = -Math.PI / 2;
	shadow.position.y = .04;
	scene.add(shadow);
	const suckPool = new THREE.Mesh(new THREE.RingGeometry(.35, 1.45, 28), new THREE.MeshBasicMaterial({
		color: 10473727,
		transparent: true,
		opacity: 0,
		depthWrite: false,
		side: THREE.DoubleSide
	}));
	suckPool.rotation.x = -Math.PI / 2;
	suckPool.position.y = .05;
	scene.add(suckPool);
	const particles = buildParticles();
	scene.add(particles.points);
	const diamonds: THREE.Mesh[] = [];
	for (let i = 0; i < 4; i++) {
		const d = new THREE.Mesh(new THREE.OctahedronGeometry(.07, 0), new THREE.MeshBasicMaterial({
			color: 15201535,
			transparent: true,
			opacity: .8,
			depthWrite: false
		}));
		d.visible = false;
		scene.add(d);
		diamonds.push(d);
	}
	ground.receiveShadow = true;
	strip.receiveShadow = true;
	pad.receiveShadow = true;
	car.group.traverse((obj) => {
		const mesh = obj as THREE.Mesh;
		if (mesh.isMesh) {
			mesh.castShadow = true;
			mesh.receiveShadow = true;
		}
	});
	for (const n of [
		...car.nozzles,
		...car.corners,
		...car.yaws
	]) {
		n.castShadow = false;
		n.receiveShadow = false;
	}
	const camera = new THREE.PerspectiveCamera(58, 1, .15, 500);
	camera.position.set(0, 3, 28);
	const m = new THREE.Matrix4();
	const xAxis = new THREE.Vector3();
	const yAxis = new THREE.Vector3();
	const zAxis = new THREE.Vector3();
	const look = new THREE.Vector3();
	const desired = new THREE.Vector3();
	let orbit = .6;
	const geos: THREE.BufferGeometry[] = [];
	const mats: THREE.Material[] = [];
	scene.traverse((obj) => {
		const mesh = obj as THREE.Mesh;
		if (mesh.geometry) geos.push(mesh.geometry);
		if (mesh.material) {
			const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
			for (const mat of list) mats.push(mat);
		}
	});
	function resize() {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		const pr = Math.min(window.devicePixelRatio || 1, 1.5);
		renderer.setPixelRatio(pr);
		renderer.setSize(w, h, false);
		camera.aspect = w / Math.max(1, h);
		camera.updateProjectionMatrix();
	}
	function update(sim: Sim, dt: number, phase: string) {
		const b = basis(sim.yaw, sim.pitch, sim.roll);
		const mx = meshX(b);
		xAxis.set(mx.x, mx.y, mx.z);
		yAxis.set(b.ux, b.uy, b.uz);
		zAxis.set(b.fx, b.fy, b.fz);
		m.makeBasis(xAxis, yAxis, zAxis);
		car.group.position.set(sim.x, sim.y, sim.z);
		car.group.quaternion.setFromRotationMatrix(m);
		const frozen = phase === "paused" || phase === "result";
		if (!frozen) {
			const spin = sim.speed / .36;
			for (const w of car.wheels) w.rotation.x += spin * dt;
		}
		const glow = .12 + sim.jet.rear * 2.5;
		for (const n of car.nozzles) (n.material as THREE.MeshStandardMaterial).emissiveIntensity = glow;
		const jets = [
			sim.jet.fl,
			sim.jet.fr,
			sim.jet.rl,
			sim.jet.rr
		];
		const noseUp = Math.max(0, sim.vecPitch);
		const noseDown = Math.max(0, -sim.vecPitch);
		const fireLeft = Math.max(0, -sim.vecRoll);
		const fireRight = Math.max(0, sim.vecRoll);
		const bias = [
			noseUp + fireLeft,
			noseUp + fireRight,
			noseDown + fireLeft,
			noseDown + fireRight
		];
		car.corners.forEach((n, i) => {
			(n.material as THREE.MeshStandardMaterial).emissiveIntensity = .1 + (jets[i] + bias[i] * .7) * 2.2;
		});
		const yawGlow = [sim.jet.yawL, sim.jet.yawR];
		car.yaws.forEach((n, i) => {
			(n.material as THREE.MeshStandardMaterial).emissiveIntensity = .1 + yawGlow[i] * 2.6;
		});
		const aero = sim.latched ? .9 : Math.abs(sim.speed) > 28 ? .02 : .36;
		car.wing.rotation.x += (aero - car.wing.rotation.x) * Math.min(1, dt * 4);
		const plumeOn = sim.jet.rear > .2;
		diamonds.forEach((d, i) => {
			d.visible = plumeOn;
			if (!plumeOn) return;
			const dist = 2.35 + i * .62;
			d.position.set(sim.x - b.fx * dist, sim.y - b.fy * dist - .04, sim.z - b.fz * dist);
			const s = (.85 + Math.sin(sim.clock * 46 + i * 1.7) * .28) * (1 - i * .16);
			d.scale.setScalar(Math.max(.2, s));
		});
		car.rocketJets.visible = sim.trim === "rocket";
		for (const obj of car.rearBits) obj.visible = sim.trim !== "performance";
		car.seats[1].visible = sim.trim !== "rocket";
		const sucking = sim.suction && (sim.grounded || sim.latched);
		const pulse = .62 + Math.sin(sim.clock * 16) * .38;
		const strong = sim.latched || sim.lifting;
		car.suctionMat.opacity = sucking ? (strong ? 0.16 + 0.14 * pulse : 0.05 + 0.05 * pulse) : 0;
		car.cone.visible = sucking;
		shadow.position.set(sim.x, .04, sim.z);
		const alt = Math.max(0, sim.y - RIDE);
		const sc = THREE.MathUtils.clamp(1.15 - alt * .04, .35, 1.2);
		shadow.scale.setScalar(sc);
		shadow.material.opacity = THREE.MathUtils.clamp(.4 - alt * .03, .05, .4);
		const onPad = sucking && !sim.latched && sim.y < 1.8;
		suckPool.visible = onPad;
		if (onPad) {
			suckPool.position.set(sim.x, .05, sim.z);
			const span = 1 + Math.min(1.4, Math.abs(sim.speed) * .02);
			suckPool.scale.set(span, span, 1);
			suckPool.material.opacity = .16 + .1 * pulse;
		}
		if (!frozen && (sim.jet.rear > .2 || sim.jet.fl + sim.jet.fr + sim.jet.rl + sim.jet.rr + sim.jet.yawL + sim.jet.yawR > .2)) spawnPlume(particles, sim, b);
		if (!frozen && sucking) spawnSuck(particles, sim, b);
		if (!frozen && sim.sfx === "land") burstVapor(particles, sim);
		if (!frozen) stepParticles(particles, dt);
		if (frozen) {
			camera.lookAt(look);
		} else if (phase === "menu") {
			orbit += dt * .18;
			desired.set(sim.x + Math.sin(orbit) * 9.2, sim.y + 2.4, sim.z + Math.cos(orbit) * 9.2);
			camera.position.lerp(desired, 1 - Math.exp(-2.5 * dt));
			look.set(sim.x, sim.y + .4, sim.z);
			camera.lookAt(look);
			camera.fov = 52;
		} else if (sim.mission === "wheels" || sim.onRibbon) {
			const dist = sim.latched ? 13 : 8.2;
			const lift = sim.latched ? 3.4 : 2.15;
			desired.set(sim.x - b.fx * dist + b.ux * lift, sim.y - b.fy * dist + b.uy * lift, sim.z - b.fz * dist + b.uz * lift);
			if (desired.y < 1.7) desired.set(sim.x + b.rx * 11, Math.max(3.5, sim.y + 2.2), sim.z + b.rz * 11);
			const kick = sim.shake + Math.min(0.6, Math.abs(sim.speed) * 0.008);
			desired.x += Math.sin(sim.clock * 29) * kick * 0.12;
			desired.y += Math.cos(sim.clock * 23) * kick * 0.06;
			camera.position.lerp(desired, 1 - Math.exp(-6 * dt));
			look.set(sim.x + b.fx * 8, sim.y + b.fy * 8 + 0.25, sim.z + b.fz * 8);
			camera.lookAt(look);
			const want = sim.latched ? 72 : 56;
			camera.fov += (want - camera.fov) * Math.min(1, dt * 3.2);
		} else if (sim.latched) {
			desired.set(16, Math.max(3.2, sim.y * .34 + 7), sim.z * .18 + CORK.z0 * .82);
			camera.position.lerp(desired, 1 - Math.exp(-3.1 * dt));
			look.set(0, Math.max(1.2, sim.y * .82), CORK.z0 - CORK.radius * .35);
			camera.lookAt(look);
			camera.fov += (44 - camera.fov) * Math.min(1, dt * 2.2);
		} else {
			const hx = -b.fx;
			const hz = -b.fz;
			const steep = Math.hypot(hx, hz) < .42;
			const dist = steep ? 16 : 10.5;
			const height = steep ? 3.4 : 2.55;
			let bx = steep ? .92 : hx;
			let bz = steep ? .28 : hz;
			const bl = Math.hypot(bx, bz) || 1;
			bx /= bl;
			bz /= bl;
			desired.set(sim.x + bx * dist, Math.max(1.4, sim.y + height), sim.z + bz * dist);
			const shake = sim.shake;
			if (shake > .01) {
				desired.x += Math.sin(sim.clock * 47) * shake * .18;
				desired.y += Math.cos(sim.clock * 53) * shake * .08;
			}
			const k = 1 - Math.exp(-3.4 * dt);
			camera.position.lerp(desired, k);
			look.set(sim.x + b.fx * 3.2, sim.y + .45, sim.z + b.fz * 3.2);
			camera.lookAt(look);
			const speedFov = THREE.MathUtils.clamp(Math.abs(sim.speed) / 40, 0, 1);
			const want = (sim.boosting ? 68 : 56) + speedFov * 4;
			camera.fov += (want - camera.fov) * Math.min(1, dt * 2.4);
		}
		camera.updateProjectionMatrix();
		sky.position.copy(camera.position);
		moon.position.set(sim.x, sim.y, sim.z).addScaledVector(moonDir, 46);
		moon.target.position.set(sim.x, sim.y + 0.4, sim.z);
		moon.target.updateMatrixWorld();
		renderer.render(scene, camera);
	}
	return {
		update,
		resize,
		dispose() {
			renderer.dispose();
			for (const g of geos) g.dispose();
			for (const mat of mats) mat.dispose();
			particles.geo.dispose();
		}
	};
}
function fullRing(right: [number, number][]) {
	const out = right.slice();
	for (let i = right.length - 2; i >= 0; i--) out.push([-right[i][0], right[i][1]]);
	return out;
}
function loftMesh(sections: { z: number; r: [number, number][] }[], material: THREE.Material, shade = true) {
	const n = fullRing(sections[0].r).length;
	const pos: number[] = [];
	const col: number[] = [];
	const idx: number[] = [];
	for (const s of sections) for (const [x, y] of fullRing(s.r)) {
		pos.push(x, y, s.z);
		if (!shade) continue;
		const rear = Math.max(0, Math.min(1, (0.35 - s.z) / 1.7));
		const belt = 0.02 - rear * 0.16;
		const t = Math.max(0, Math.min(1, (y - belt) / 0.14));
		const k = t * t * (3 - 2 * t);
		col.push(0.05 + 0.91 * k, 0.05 + 0.89 * k, 0.06 + 0.86 * k);
	}
	for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < n; j++) {
		const j2 = (j + 1) % n;
		const a = i * n + j;
		const b = i * n + j2;
		const c = (i + 1) * n + j;
		const d = (i + 1) * n + j2;
		idx.push(a, c, b, b, c, d);
	}
	const cap = (sectionIndex: number, outward: number) => {
		const base = sectionIndex * n;
		const z = sections[sectionIndex].z;
		let cy = 0;
		for (let j = 0; j < n; j++) cy += pos[(base + j) * 3 + 1];
		cy /= n;
		const center = pos.length / 3;
		pos.push(0, cy, z);
		if (shade) {
			const rear = Math.max(0, Math.min(1, (0.35 - z) / 1.7));
			const belt = 0.02 - rear * 0.16;
			const t = Math.max(0, Math.min(1, (cy - belt) / 0.14));
			const k = t * t * (3 - 2 * t);
			col.push(0.05 + 0.91 * k, 0.05 + 0.89 * k, 0.06 + 0.86 * k);
		}
		for (let j = 0; j < n; j++) {
			const a = base + j;
			const b = base + (j + 1) % n;
			if (outward > 0) idx.push(center, a, b);
			else idx.push(center, b, a);
		}
	};
	cap(0, 1);
	cap(sections.length - 1, -1);
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	if (shade) geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
	geo.setIndex(idx);
	geo.computeVertexNormals();
	return new THREE.Mesh(geo, material);
}
function plateTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const g = canvas.getContext("2d");
  if (!g) return new THREE.Texture();
  g.fillStyle = "#eceae4";
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = "#1a1c20";
  g.lineWidth = 8;
  g.strokeRect(4, 4, 248, 88);
  g.fillStyle = "#14161a";
  g.font = "700 34px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("ROADSTER", 128, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function buildCar() {
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xe6e2da,
    roughness: 0.28,
    metalness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    side: THREE.DoubleSide,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.55, metalness: 0.35 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c0e12,
    roughness: 0.04,
    metalness: 0.88,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    side: THREE.DoubleSide,
  });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff6e8, emissive: 0xfff3d4, emissiveIntensity: 2.6 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xe10600, emissiveIntensity: 3 });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xd5dde8,
    metalness: 0.95,
    roughness: 0.16,
    emissive: 0xc5dcff,
    emissiveIntensity: 0.08,
  });
  const face = new THREE.MeshStandardMaterial({
    color: 0x12141a,
    metalness: 0.7,
    roughness: 0.32,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9, metalness: 0.04 });

  const hard = (half: number, y0: number, y1: number): [number, number][] => {
    const rise = Math.max(0.04, (y1 - y0) * 0.4);
    return [
      [0, y0],
      [half * 0.9, y0],
      [half, y0 + rise],
      [half * 0.97, y1],
      [half * 0.42, y1],
      [0, y1],
    ];
  };
  const shell = loftMesh(
    [
      { z: 2.08, r: hard(0.84, -0.26, -0.08) },
      { z: 1.68, r: hard(0.94, -0.32, 0.0) },
      { z: 1.22, r: hard(0.99, -0.34, 0.1) },
      { z: 0.62, r: hard(0.96, -0.34, 0.16) },
      { z: 0.05, r: hard(0.94, -0.34, 0.18) },
      { z: -0.7, r: hard(0.92, -0.32, 0.2) },
      { z: -1.22, r: hard(0.95, -0.3, 0.2) },
      { z: -1.58, r: hard(0.97, -0.28, 0.16) },
      { z: -1.76, r: hard(0.92, -0.24, 0.12) },
    ],
    paint,
    false,
  );
  const canopy = loftMesh(
    [
      { z: 0.48, r: hard(0.62, 0.15, 0.17) },
      { z: 0.12, r: hard(0.54, 0.16, 0.36) },
      { z: -0.22, r: hard(0.46, 0.18, 0.42) },
      { z: -0.55, r: hard(0.36, 0.2, 0.32) },
      { z: -0.78, r: hard(0.24, 0.22, 0.26) },
    ],
    glassMat,
    false,
  );
  const lipMat = new THREE.MeshStandardMaterial({ color: 0xf5f7fa, metalness: 1, roughness: 0.1 });
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 0.28), dark);
  bumper.position.set(0, -0.28, 1.96);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.012, 0.016), lipMat);
  lip.position.set(0, -0.08, 2.09);
  const rocker = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.06, 3.2), dark);
  rocker.position.set(0, -0.4, 0.0);
  group.add(shell, canopy, bumper, lip, rocker);
  for (const s of [-1, 1] as const) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.016, 0.016), lamp);
    led.position.set(s * 0.58, -0.05, 2.07);
    group.add(led);
  }

  const fascia = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.46, 0.1), dark);
  fascia.position.set(0, -0.02, -1.8);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.03, 0.025), tailMat);
  tailBar.position.set(0, 0.16, -1.86);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.12),
    new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45, metalness: 0.15 }),
  );
  plate.position.set(0, 0.02, -1.86);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.34), dark);
  diffuser.position.set(0, -0.28, -1.72);
  diffuser.rotation.x = 0.22;
  group.add(fascia, tailBar, plate, diffuser);
  for (const s of [-1, 1] as const) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.14), dark);
    cheek.position.set(s * 0.86, -0.04, -1.76);
    cheek.rotation.y = s * -0.35;
    group.add(cheek);
  }
  for (const x of [-0.46, -0.22, 0, 0.22, 0.46]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.18, 0.2), dark);
    fin.position.set(x, -0.18, -1.86);
    group.add(fin);
  }

  const nozzles: THREE.Mesh[] = [];
  const rearBits: THREE.Object3D[] = [];
  const nozzleGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.08, 16);
  for (const x of [-0.33, -0.11, 0.11, 0.33]) {
    const n = new THREE.Mesh(nozzleGeo, gold.clone());
    n.rotation.x = Math.PI / 2;
    n.position.set(x, -0.08, -1.88);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 8, 18), gold);
    lip.position.copy(n.position);
    group.add(n, lip);
    nozzles.push(n);
    rearBits.push(n, lip);
  }
  const outerGeo = new THREE.CylinderGeometry(0.07, 0.1, 0.16, 16);
  for (const s of [-1, 1] as const) {
    const n = new THREE.Mesh(outerGeo, gold.clone());
    n.rotation.x = Math.PI / 2 + 0.55;
    n.position.set(s * 0.68, -0.22, -1.9);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 8, 18), gold);
    lip.position.copy(n.position);
    lip.rotation.x = 0.55;
    group.add(n, lip);
    nozzles.push(n);
    rearBits.push(n, lip);
  }

  const wingMat = new THREE.MeshStandardMaterial({ color: 0x2c2926, metalness: 0.82, roughness: 0.28 });
  const wing = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.03, 0.58), wingMat);
  blade.position.set(0, 0.34, 0.02);
  blade.rotation.x = -0.14;
  wing.add(blade);
  for (const s of [-1, 1] as const) {
    const end = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.5), wingMat);
    end.position.set(s * 0.96, 0.16, 0.02);
    end.rotation.z = s * -0.22;
    wing.add(end);
  }
  wing.position.set(0, 0.12, -1.78);
  group.add(wing);

  const wheels: THREE.Group[] = [];
  for (const [x, z] of [
    [-0.9, 1.32],
    [0.9, 1.32],
    [-0.9, -1.42],
    [0.9, -1.42],
  ] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.18, z);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.058, 12, 28), tireMat);
    tire.rotation.y = Math.PI / 2;
    pivot.add(tire);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 20), face);
    dish.rotation.z = Math.PI / 2;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.016, 8, 28), gold);
    lip.rotation.y = Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 12), dark);
    cap.rotation.z = Math.PI / 2;
    pivot.add(dish, lip, cap);
    const side = x > 0 ? 1 : -1;
    for (let i = 0; i < 5; i++) {
      const arm = new THREE.Group();
      arm.rotation.x = (i / 5) * Math.PI * 2;
      const bladeW = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.09), gold);
      bladeW.position.set(side * 0.04, 0.1, 0);
      arm.add(bladeW);
      pivot.add(arm);
    }
    group.add(pivot);
    wheels.push(pivot);
  }

  const rocketJets = new THREE.Group();
  const corners: THREE.Mesh[] = [];
  const yaws: THREE.Mesh[] = [];
  const downGeo = new THREE.CylinderGeometry(0.055, 0.09, 0.1, 12);
  for (const [x, z] of [
    [-0.72, 0.95],
    [0.72, 0.95],
    [-0.72, -1.15],
    [0.72, -1.15],
  ] as const) {
    const n = new THREE.Mesh(downGeo, gold.clone());
    n.position.set(x, -0.36, z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 16), gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, -0.42, z);
    rocketJets.add(n, ring);
    corners.push(n);
  }
  for (const s of [-1, 1] as const) {
    const n = new THREE.Mesh(nozzleGeo, gold.clone());
    n.rotation.z = Math.PI / 2;
    n.position.set(s * 0.86, 0.08, 2.05);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.01, 6, 14), gold);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(s * 0.94, 0.08, 2.05);
    rocketJets.add(n, ring);
    yaws.push(n);
  }
  group.add(rocketJets);

  const suctionMat = new THREE.MeshBasicMaterial({
    color: 0xb7dcff,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.62, 28), suctionMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.4;
  group.add(ring);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.42, 16, 1, true), suctionMat);
  cone.rotation.x = Math.PI;
  cone.position.y = -0.58;
  group.add(cone);

  const seatMat = new THREE.MeshStandardMaterial({ color: 0xf7f4ee, roughness: 0.72 });
  const seats: THREE.Mesh[] = [];
  for (const x of [-0.22, 0.22]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.36), seatMat);
    s.position.set(x, 0.2, -0.15);
    group.add(s);
    seats.push(s);
  }

  const keep = new Set<THREE.Object3D>([ring, cone]);
  for (const child of [...group.children]) {
    if (!keep.has(child)) group.remove(child);
  }
  attachRoadster(group);

  return { group, wheels, nozzles, corners, yaws, rearBits, rocketJets, seats, suctionMat, cone, wing };
}

function publicUrl(path: string) {
  if (typeof window === "undefined") return path;
  const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
  return `${prefix}${path}`;
}

function attachRoadster(group: THREE.Group) {
  const draco = new DRACOLoader();
  draco.setDecoderPath(publicUrl("/draco/"));
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.load(publicUrl("/models/roadster.glb"), (gltf) => {
    const wrap = new THREE.Group();
    wrap.rotation.y = Math.PI / 2;
    wrap.add(gltf.scene);
    wrap.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(wrap).getSize(new THREE.Vector3());
    wrap.scale.setScalar(4.25 / Math.max(size.z, 0.001));
    wrap.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromObject(wrap);
    const center = fitted.getCenter(new THREE.Vector3());
    wrap.position.set(-center.x, -0.52 - fitted.min.y, -center.z);
    wrap.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    group.add(wrap);
    draco.dispose();
  });
}

function addGantry(scene: THREE.Scene) {
	const steel = new THREE.MeshStandardMaterial({
		color: 9279139,
		metalness: .72,
		roughness: .32
	});
	const beam = new THREE.Mesh(new THREE.BoxGeometry(14, .28, .28), steel);
	beam.position.set(0, 4.2, 70);
	scene.add(beam);
	for (const x of [-6.2, 6.2]) {
		const post = new THREE.Mesh(new THREE.BoxGeometry(.28, 4.2, .28), steel);
		post.position.set(x, 2.1, 70);
		post.castShadow = true;
		scene.add(post);
	}
	for (const [i, color] of [
		3789651,
		16765514,
		14747136
	].entries()) {
		const lamp = new THREE.Mesh(new THREE.SphereGeometry(.16, 10, 8), new THREE.MeshStandardMaterial({
			color,
			emissive: color,
			emissiveIntensity: 1.5
		}));
		lamp.position.set(-.7 + i * .7, 3.85, 70);
		scene.add(lamp);
	}
	const line = new THREE.Mesh(new THREE.BoxGeometry(12, .045, .2), new THREE.MeshStandardMaterial({
		color: 15986662,
		emissive: 15986662,
		emissiveIntensity: .4
	}));
	line.position.set(0, .05, 46);
	scene.add(line);
	const board = makeSign("60 MPH");
	board.scale.set(.5, .5, .5);
	board.position.set(8.2, 1.5, 46);
	board.rotation.y = -Math.PI / 2;
	scene.add(board);
}
function addCork(scene: THREE.Scene) {
	scene.add(loopStrip("deck", 0, 0, 11845320, .38, .58));
	scene.add(loopStrip("center", 0, 0, 15986662, .45, .1));
	scene.add(loopStrip("wall", -1, .55, 15921128, .35, .2));
	scene.add(loopStrip("wall", 1, .55, 14747136, .35, .15));
	const steel = new THREE.MeshStandardMaterial({
		color: 7173504,
		metalness: .72,
		roughness: .38
	});
	const dark = new THREE.MeshStandardMaterial({
		color: 2896184,
		metalness: .6,
		roughness: .45
	});
	for (let i = 1; i <= 10; i++) {
		const f = corkFrame(i / 11);
		const h = Math.max(.6, f.y);
		for (const side of [-1, 1]) {
			const x = side * (CORK_HALF + .85);
			const post = new THREE.Mesh(new THREE.CylinderGeometry(.11, .16, h, 6), steel);
			post.position.set(x, h / 2, f.z);
			post.castShadow = true;
			scene.add(post);
			if (f.theta < 1.15) {
				const brace = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, Math.hypot(CORK_HALF + .85, .2)), dark);
				brace.position.set(side * (CORK_HALF * .5 + .4), Math.max(.4, f.y - .7), f.z);
				brace.lookAt(x, Math.max(.4, f.y - .7), f.z);
				scene.add(brace);
			}
		}
	}
	const crown = corkFrame(.98);
	const lip = new THREE.Mesh(new THREE.BoxGeometry(CORK_HALF * 2, .08, .45), new THREE.MeshStandardMaterial({
		color: 14747136,
		emissive: 14747136,
		emissiveIntensity: .85
	}));
	lip.position.set(0, crown.y + crown.ny * .12, crown.z + crown.nz * .12);
	scene.add(lip);
	const mark = corkFrame(0);
	const mouth = new THREE.Mesh(new THREE.BoxGeometry(CORK_HALF * 2.05, .06, .35), new THREE.MeshStandardMaterial({
		color: 15986662,
		emissive: 15986662,
		emissiveIntensity: .25
	}));
	mouth.position.set(0, mark.y + .06, mark.z + .2);
	scene.add(mouth);
}
function columnHitsTrack(all: RailPoint[], self: RailPoint, x: number, z: number, top: number) {
	for (const q of all) {
		if (Math.abs(q.y - self.y) < 5 && (q.x - self.x) * (q.x - self.x) + (q.z - self.z) * (q.z - self.z) < 80) continue;
		if (q.y < 1.4 || q.y > top - 1.1) continue;
		const dx = q.x - x;
		const dz = q.z - z;
		if (dx * dx + dz * dz < 11) return true;
	}
	return false;
}
function addTrestle(scene: THREE.Scene, all: RailPoint[], p: RailPoint, steel: THREE.Material) {
	const fx = p.ry * p.uz - p.rz * p.uy;
	const fz = p.rx * p.uy - p.ry * p.ux;
	const fl = Math.hypot(fx, fz);
	if (fl < 0.35 || Math.abs(p.uy) < 0.62) return;
	const rx = -fz / fl;
	const rz = fx / fl;
	const inverted = p.uy < 0;
	const beamY = p.y + (inverted ? 1.45 : -1.45);
	if (beamY < 2.4) return;
	const spread = p.half + 1.45;
	const left = { x: p.x - rx * spread, z: p.z - rz * spread };
	const right = { x: p.x + rx * spread, z: p.z + rz * spread };
	if (columnHitsTrack(all, p, left.x, left.z, beamY) || columnHitsTrack(all, p, right.x, right.z, beamY)) return;
	for (const c of [left, right]) {
		const col = new THREE.Mesh(new THREE.BoxGeometry(0.24, beamY, 0.24), steel);
		col.position.set(c.x, beamY / 2, c.z);
		col.castShadow = true;
		scene.add(col);
	}
	const beam = new THREE.Mesh(new THREE.BoxGeometry(spread * 2, 0.2, 0.22), steel);
	beam.position.set(p.x, beamY, p.z);
	beam.rotation.y = Math.atan2(rz, rx);
	beam.castShadow = true;
	scene.add(beam);
	if (!inverted && beamY > 8) {
		const a = new THREE.Vector3(left.x, 0.6, left.z);
		const b = new THREE.Vector3(right.x, beamY - 0.15, right.z);
		const brace = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, a.distanceTo(b)), steel);
		brace.position.copy(a).lerp(b, 0.5);
		brace.lookAt(b);
		brace.castShadow = true;
		scene.add(brace);
	}
}
function addHotWheels(scene: THREE.Scene) {
	const orange = new THREE.MeshStandardMaterial({ color: 0xf15a22, roughness: 0.45, metalness: 0.12, side: THREE.DoubleSide });
	const yellow = new THREE.MeshStandardMaterial({
		color: 0xffd000,
		roughness: 0.4,
		emissive: 0xaa7700,
		emissiveIntensity: 0.2,
		side: THREE.DoubleSide,
	});
	const blue = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.35, metalness: 0.4, side: THREE.DoubleSide });
	const steel = new THREE.MeshStandardMaterial({ color: 0x8a9098, metalness: 0.7, roughness: 0.32 });
	const runs = courseRibbons();
	const all = runs.flat();
	for (const pts of runs) {
		scene.add(trackRibbon(pts, 0, 0.02, 0, orange));
		scene.add(trackRibbon(pts, 0, -0.08, 0, orange));
		scene.add(trackRibbon(pts, 0.12, 0.055, 0, yellow));
		scene.add(trackRibbon(pts, 0.12, -0.115, 0, yellow));
		scene.add(trackRibbon(pts, 0.1, 0.28, 1, blue));
		scene.add(trackRibbon(pts, 0.1, 0.28, -1, blue));
		scene.add(trackRibbon(pts, 0.08, -0.16, 1, blue));
		scene.add(trackRibbon(pts, 0.08, -0.16, -1, blue));
		for (let i = 10; i < pts.length; i += 16) addTrestle(scene, all, pts[i], steel);
	}
	const mark = courseLine();
	const gate = new THREE.Mesh(new THREE.BoxGeometry(COURSE.half * 2 + 0.4, 0.1, 0.12), yellow);
	gate.position.set(mark.x, mark.y + 2.6, mark.z);
	scene.add(gate);
	for (const s of [-1, 1]) {
		const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), blue);
		post.position.set(mark.x + s * (COURSE.half + 0.1), mark.y + 1.3, mark.z);
		scene.add(post);
	}
	const line = new THREE.Mesh(new THREE.BoxGeometry(COURSE.half * 2, 0.02, 0.45), yellow);
	line.position.set(mark.x, mark.y + 0.08, mark.z);
	scene.add(line);
}
function trackRibbon(pts: RailPoint[], half: number, lift: number, side: number, material: THREE.Material) {
	const pos: number[] = [];
	const idx: number[] = [];
	for (const p of pts) {
	const span = half === 0 ? p.half : half;
	const lateral = side === 0 ? 0 : side * p.half;
	const ox = p.rx * lateral + p.ux * lift;
	const oy = p.ry * lateral + p.uy * lift;
	const oz = p.rz * lateral + p.uz * lift;
	pos.push(p.x + ox - p.rx * span, p.y + oy - p.ry * span, p.z + oz - p.rz * span);
	pos.push(p.x + ox + p.rx * span, p.y + oy + p.ry * span, p.z + oz + p.rz * span);
	}
	for (let i = 0; i < pts.length - 1; i++) {
		const a = i * 2;
		idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	geo.setIndex(idx);
	geo.computeVertexNormals();
	const mesh = new THREE.Mesh(geo, material);
	mesh.receiveShadow = true;
	mesh.castShadow = true;
	return mesh;
}
var CORK_HALF = 3.2;
function loopStrip(kind: string, side: number, wall: number, color: number, rough: number, metal: number) {
	const seg = 56;
	const geo = new THREE.BufferGeometry();
	const pos = [];
	const idx = [];
	const half = kind === "center" ? .12 : CORK_HALF;
	const thick = .38;
	for (let i = 0; i <= seg; i++) {
		const f = corkFrame(i / seg);
		const y0 = f.y + (kind === "center" ? f.ny * .04 : 0);
		const z0 = f.z + (kind === "center" ? f.nz * .04 : 0);
		const y1 = f.y - f.ny * (kind === "deck" ? thick : 0) + f.ny * wall + (kind === "center" ? f.ny * .04 : 0);
		const z1 = f.z - f.nz * (kind === "deck" ? thick : 0) + f.nz * wall + (kind === "center" ? f.nz * .04 : 0);
		if (kind === "wall") {
			const x = side * CORK_HALF;
			pos.push(x, f.y, f.z, x + side * .16, f.y, f.z, x, y1, z1, x + side * .16, y1, z1);
		} else pos.push(-half, y0, z0, half, y0, z0, -half, kind === "center" ? y0 : y1, kind === "center" ? z0 : z1, half, kind === "center" ? y0 : y1, kind === "center" ? z0 : z1);
	}
	const stride = 4;
	for (let i = 0; i < seg; i++) {
		const a = i * stride;
		idx.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
		idx.push(a + 2, a + 3, a + stride + 2, a + 3, a + stride + 3, a + stride + 2);
		idx.push(a, a + 2, a + stride, a + 2, a + stride + 2, a + stride);
		idx.push(a + 1, a + stride + 1, a + 3, a + 3, a + stride + 1, a + stride + 3);
	}
	geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	geo.setIndex(idx);
	geo.computeVertexNormals();
	const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
		color,
		roughness: rough,
		metalness: metal,
		emissive: kind === "wall" && side > 0 ? 8000008 : 0,
		emissiveIntensity: kind === "wall" && side > 0 ? .35 : 0,
		side: THREE.DoubleSide
	}));
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	return mesh;
}
function addStrip(scene: THREE.Scene) {
	const lineMat = new THREE.MeshStandardMaterial({
		color: 15196628,
		roughness: .6
	});
	const edge = (x: number) => {
		const m = new THREE.Mesh(new THREE.BoxGeometry(.12, .04, 150), lineMat);
		m.position.set(x, .03, -10);
		scene.add(m);
	};
	edge(-6);
	edge(6);
	const start = new THREE.Mesh(new THREE.BoxGeometry(12, .05, .4), new THREE.MeshStandardMaterial({
		color: 15986662,
		emissive: 15986662,
		emissiveIntensity: .2
	}));
	start.position.set(0, .04, 58);
	scene.add(start);
}
function addLineup(scene: THREE.Scene) {
	for (const v of LINEUP) {
		const g = new THREE.Group();
		g.position.set(0, 0, v.z);
		if (v.id === "cybercab") styleCab(g);
		else if (v.id === "model3") styleSedan(g, 1.35, .55, 4.4);
		else if (v.id === "modely") styleSedan(g, 1.55, .7, 4.6);
		else if (v.id === "cybertruck") styleTruck(g);
		else styleSemi(g);
		scene.add(g);
	}
}
function parkWheels(g: THREE.Group, z: number[], y = 0.32, r = 0.32, track = 0.85) {
	const mat = new THREE.MeshStandardMaterial({
		color: 1315860,
		roughness: .85,
		metalness: .2
	});
	const geo = new THREE.CylinderGeometry(r, r, .2, 10);
	for (const zz of z) for (const x of [-track, track]) {
		const w = new THREE.Mesh(geo, mat);
		w.rotation.z = Math.PI / 2;
		w.position.set(x, y, zz);
		g.add(w);
	}
}
function styleCab(g: THREE.Group) {
	const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, .7, 3.2), new THREE.MeshStandardMaterial({
		color: 13017674,
		roughness: .28,
		metalness: .62
	}));
	body.position.y = .55;
	g.add(body);
	const visor = new THREE.Mesh(new THREE.BoxGeometry(1.7, .28, .08), new THREE.MeshStandardMaterial({
		color: GLASS,
		metalness: .8,
		roughness: .15,
		emissive: 3811858,
		emissiveIntensity: .4
	}));
	visor.position.set(0, .78, 1.2);
	g.add(visor);
	parkWheels(g, [1.05, -1.05], .28, .28, .82);
}
function styleSedan(g: THREE.Group, h: number, cabin: number, len: number) {
	const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, h * .45, len), new THREE.MeshStandardMaterial({
		color: 15198186,
		roughness: .35,
		metalness: .25
	}));
	body.position.y = h * .28;
	g.add(body);
	const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, cabin, 2.1), new THREE.MeshStandardMaterial({
		color: 1844272,
		metalness: .7,
		roughness: .15
	}));
	cab.position.set(0, h * .45 + cabin * .35, -.15);
	g.add(cab);
	const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.3, .06, .06), new THREE.MeshStandardMaterial({
		color: 16774368,
		emissive: 16773584,
		emissiveIntensity: .6
	}));
	lamp.position.set(0, h * .32, len * .48);
	g.add(lamp);
	parkWheels(g, [len * .32, -len * .32], .3, .3, .86);
}
function styleTruck(g: THREE.Group) {
	const mat = new THREE.MeshStandardMaterial({
		color: STEEL,
		roughness: .28,
		metalness: .85
	});
	const body = new THREE.Mesh(new THREE.BoxGeometry(2.05, .85, 5.4), mat);
	body.position.y = .7;
	g.add(body);
	const bed = new THREE.Mesh(new THREE.BoxGeometry(2.05, .7, 2.2), mat);
	bed.position.set(0, 1.15, -1.2);
	g.add(bed);
	const glass = new THREE.Mesh(new THREE.BoxGeometry(1.7, .45, .08), new THREE.MeshStandardMaterial({
		color: 1119256,
		metalness: .6,
		roughness: .1
	}));
	glass.position.set(0, 1.15, 1.55);
	glass.rotation.x = -.4;
	g.add(glass);
	const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, .06, .08), new THREE.MeshStandardMaterial({
		color: 16774368,
		emissive: 16769704,
		emissiveIntensity: .8
	}));
	bar.position.set(0, 1.45, 1.85);
	g.add(bar);
	parkWheels(g, [1.7, -1.7], .38, .38, .95);
}
function styleSemi(g: THREE.Group) {
	const white = new THREE.MeshStandardMaterial({
		color: 15921906,
		roughness: .4,
		metalness: .2
	});
	const cab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, 2.6), white);
	cab.position.set(0, 1.7, 3.2);
	g.add(cab);
	const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.55, 3.5, 6.4), white);
	trailer.position.set(0, 2.05, -1.6);
	g.add(trailer);
	const glass = new THREE.Mesh(new THREE.BoxGeometry(2.2, .7, .08), new THREE.MeshStandardMaterial({
		color: 1318956,
		metalness: .6,
		roughness: .1
	}));
	glass.position.set(0, 2.3, 4.45);
	g.add(glass);
	const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.56, .18, 6.4), new THREE.MeshStandardMaterial({
		color: 14747136,
		emissive: 7996416,
		emissiveIntensity: .25
	}));
	stripe.position.set(0, 3.5, -1.6);
	g.add(stripe);
	parkWheels(g, [
		3.3,
		2.2,
		-3.6,
		-2.2
	], .5, .48, 1.05);
}
function addBarriers(scene: THREE.Scene) {
	const mat = new THREE.MeshStandardMaterial({
		color: 14209734,
		roughness: .7
	});
	const len = BARRIER.z0 - BARRIER.z1;
	for (const side of [-1, 1]) {
		const m = new THREE.Mesh(new THREE.BoxGeometry(.4, BARRIER.h, len), mat);
		m.position.set(side * BARRIER.x, BARRIER.h / 2, (BARRIER.z0 + BARRIER.z1) / 2);
		scene.add(m);
		const stripe = new THREE.Mesh(new THREE.BoxGeometry(.42, .12, len), new THREE.MeshStandardMaterial({
			color: 14747136,
			emissive: 7996416,
			emissiveIntensity: .4
		}));
		stripe.position.set(side * BARRIER.x, BARRIER.h * .72, (BARRIER.z0 + BARRIER.z1) / 2);
		scene.add(stripe);
	}
}
function addSetDressing(scene: THREE.Scene) {
	const starN = 160;
	const starPos = /* @__PURE__ */ new Float32Array(480);
	for (let i = 0; i < starN; i++) {
		const th = Math.random() * Math.PI * 2;
		const ph = .15 + Math.random() * .7;
		const r = 170;
		starPos[i * 3] = Math.cos(th) * Math.cos(ph) * r;
		starPos[i * 3 + 1] = 30 + Math.sin(ph) * r * .55;
		starPos[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * r - 40;
	}
	const starGeo = new THREE.BufferGeometry();
	starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
	scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
		color: 14673906,
		size: 1.1,
		transparent: true,
		opacity: .8,
		depthWrite: false,
		fog: false
	})));
	const poolMat = new THREE.MeshBasicMaterial({
		color: 16761466,
		transparent: true,
		opacity: .09,
		depthWrite: false
	});
	for (const [x, z] of [
		[0, 40],
		[0, -8],
		[0, -90],
		[0, -250]
	]) {
		const pool = new THREE.Mesh(new THREE.CircleGeometry(11, 20), poolMat);
		pool.rotation.x = -Math.PI / 2;
		pool.position.set(x, .03, z);
		scene.add(pool);
	}
	const stand = new THREE.Mesh(new THREE.BoxGeometry(6, 3.2, 42), new THREE.MeshStandardMaterial({
		color: 1777448,
		roughness: .8,
		metalness: .2
	}));
	stand.position.set(20, 1.6, 20);
	scene.add(stand);
	const phones = new THREE.InstancedMesh(new THREE.BoxGeometry(.18, .12, .08), new THREE.MeshStandardMaterial({
		color: 16769456,
		emissive: 16762218,
		emissiveIntensity: .9
	}), 80);
	const dummy = new THREE.Object3D();
	let n = 0;
	for (let row = 0; row < 4; row++) for (let i = 0; i < 20; i++) {
		dummy.position.set(17.2, .8 + row * .55, 2 + i * 1.9);
		dummy.updateMatrix();
		phones.setMatrixAt(n++, dummy.matrix);
	}
	scene.add(phones);
	const legMat = new THREE.MeshStandardMaterial({
		color: 10134448,
		metalness: .7,
		roughness: .35
	});
	const top = new THREE.Mesh(new THREE.BoxGeometry(6, .4, 6), legMat);
	top.position.set(-58, 16, -30);
	scene.add(top);
	for (const [x, z] of [
		[-3, -3],
		[3, -3],
		[0, 3]
	]) {
		const leg = new THREE.Mesh(new THREE.CylinderGeometry(.28, .45, 16, 6), legMat);
		leg.position.set(-58 + x, 8, -30 + z);
		leg.rotation.z = x * .08;
		leg.rotation.x = z * -.08;
		scene.add(leg);
	}
	const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 7, 12), new THREE.MeshStandardMaterial({
		color: 15723748,
		roughness: .45,
		metalness: .15
	}));
	tank.position.set(-58, 20, -30);
	scene.add(tank);
	const poleMat = new THREE.MeshStandardMaterial({
		color: 2237998,
		metalness: .5,
		roughness: .4
	});
	for (const [x, y, z, tz] of [
		[
			14,
			12,
			-70,
			-88
		],
		[
			-14,
			12,
			-100,
			-90
		],
		[
			10,
			16,
			-248,
			-268
		]
	]) {
		const spot = new THREE.SpotLight(16773584, 46, 70, .55, .55, 1.4);
		spot.position.set(x, y, z);
		spot.target.position.set(0, 0, tz);
		scene.add(spot, spot.target);
	}
	for (const [x, z] of [
		[14, 70],
		[-14, 40],
		[14, -10],
		[-16, -70],
		[16, -150],
		[-16, -230]
	]) {
		const pole = new THREE.Mesh(new THREE.CylinderGeometry(.12, .16, 8, 6), poleMat);
		pole.position.set(x, 4, z);
		scene.add(pole);
		const head = new THREE.Mesh(new THREE.BoxGeometry(.8, .25, .4), new THREE.MeshStandardMaterial({
			color: 16769717,
			emissive: 16757338,
			emissiveIntensity: .8
		}));
		head.position.set(x, 8, z);
		scene.add(head);
	}
	const rng = mulberry(7);
	const bush = new THREE.InstancedMesh(new THREE.ConeGeometry(.8, 1.6, 5), new THREE.MeshStandardMaterial({
		color: 4015667,
		roughness: 1
	}), 70);
	for (let i = 0; i < 70; i++) {
		const side = rng() > .5 ? 1 : -1;
		dummy.position.set(side * (18 + rng() * 30), .7, 90 - rng() * 360);
		dummy.scale.setScalar(.6 + rng() * 1.4);
		dummy.rotation.y = rng() * 6;
		dummy.updateMatrix();
		bush.setMatrixAt(i, dummy.matrix);
	}
	scene.add(bush);
	const sign = makeSign("ROADSTER\nMCGREGOR");
	sign.position.set(-8, 2.2, 78);
	scene.add(sign);
	const sign2 = makeSign("KICKFLIP");
	sign2.position.set(9.2, 2.2, -40);
	scene.add(sign2);
	const sign3 = makeSign("UPSIDE\nDOWN");
	sign3.position.set(11, 3.4, -232);
	scene.add(sign3);
}
function makeSign(text: string) {
	const c = document.createElement("canvas");
	c.width = 512;
	c.height = 256;
	const g = c.getContext("2d")!;
	g.fillStyle = "#141821";
	g.fillRect(0, 0, 512, 256);
	g.strokeStyle = "#e10600";
	g.lineWidth = 8;
	g.strokeRect(8, 8, 496, 240);
	g.fillStyle = "#f3efe6";
	g.font = "700 72px sans-serif";
	g.textAlign = "center";
	text.split("\n").forEach((line, i) => g.fillText(line, 256, 110 + i * 78));
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	return new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshStandardMaterial({
		map: tex,
		roughness: .6,
		metalness: .1
	}));
}
function buildParticles() {
	const count = 160;
	const pos = /* @__PURE__ */ new Float32Array(480);
	const life = new Float32Array(count);
	const vel = /* @__PURE__ */ new Float32Array(480);
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
	const mat = new THREE.PointsMaterial({
		color: 14017791,
		size: .35,
		transparent: true,
		opacity: .7,
		depthWrite: false
	});
	const points = new THREE.Points(geo, mat);
	points.frustumCulled = false;
	return {
		points,
		geo,
		pos,
		life,
		vel,
		cursor: 0
	};
}
function burstVapor(p: ReturnType<typeof buildParticles>, sim: Sim) {
	for (let n = 0; n < 22; n++) {
		const i3 = p.cursor * 3;
		p.life[p.cursor] = .55 + Math.random() * .45;
		p.cursor = (p.cursor + 1) % p.life.length;
		p.pos[i3] = sim.x + (Math.random() - .5) * 2.4;
		p.pos[i3 + 1] = Math.max(.15, sim.y) + Math.random() * .35;
		p.pos[i3 + 2] = sim.z + (Math.random() - .5) * 2.6;
		p.vel[i3] = (Math.random() - .5) * 2.2;
		p.vel[i3 + 1] = .8 + Math.random() * 1.6;
		p.vel[i3 + 2] = (Math.random() - .5) * 2.2;
	}
}
function spawnPlume(p: ReturnType<typeof buildParticles>, sim: Sim, b: ReturnType<typeof basis>) {
	const j = sim.jet;
	const spots = [
		{
			w: j.rear,
			px: 0,
			py: -.02,
			pz: -2.05,
			ex: 0,
			ey: .05,
			ez: -1
		},
		{
			w: j.fl,
			px: -.78,
			py: -.48,
			pz: .92,
			ex: 0,
			ey: -1,
			ez: 0
		},
		{
			w: j.fr,
			px: .78,
			py: -.48,
			pz: .92,
			ex: 0,
			ey: -1,
			ez: 0
		},
		{
			w: j.rl,
			px: -.78,
			py: -.48,
			pz: -1.22,
			ex: 0,
			ey: -1,
			ez: 0
		},
		{
			w: j.rr,
			px: .78,
			py: -.48,
			pz: -1.22,
			ex: 0,
			ey: -1,
			ez: 0
		},
		{
			w: j.yawL,
			px: -1.08,
			py: .1,
			pz: 1.96,
			ex: -1,
			ey: 0,
			ez: 0
		},
		{
			w: j.yawR,
			px: 1.08,
			py: .1,
			pz: 1.96,
			ex: 1,
			ey: 0,
			ez: 0
		}
	];
	for (const s of spots) {
		if (s.w < .28) continue;
		const i3 = p.cursor * 3;
		p.life[p.cursor] = .18 + Math.random() * .16;
		p.cursor = (p.cursor + 1) % p.life.length;
		const ox = b.rx * s.px + b.ux * s.py + b.fx * s.pz;
		const oy = b.ry * s.px + b.uy * s.py + b.fy * s.pz;
		const oz = b.rz * s.px + b.uz * s.py + b.fz * s.pz;
		const ex = b.rx * s.ex + b.ux * s.ey + b.fx * s.ez;
		const ey = b.ry * s.ex + b.uy * s.ey + b.fy * s.ez;
		const ez = b.rz * s.ex + b.uz * s.ey + b.fz * s.ez;
		p.pos[i3] = sim.x + ox;
		p.pos[i3 + 1] = sim.y + oy;
		p.pos[i3 + 2] = sim.z + oz;
		const sp = 5 + Math.random() * 5;
		p.vel[i3] = ex * sp;
		p.vel[i3 + 1] = ey * sp;
		p.vel[i3 + 2] = ez * sp;
	}
}
function spawnSuck(p: ReturnType<typeof buildParticles>, sim: Sim, b: ReturnType<typeof basis>) {
	for (let i = 0; i < 2; i++) {
		const i3 = p.cursor * 3;
		p.life[p.cursor] = .16 + Math.random() * .14;
		p.cursor = (p.cursor + 1) % p.life.length;
		const sx = (Math.random() - .5) * 1.5;
		const sz = (Math.random() - .5) * 2.2;
		p.pos[i3] = sim.x + b.rx * sx + b.fx * sz - b.ux * .02;
		p.pos[i3 + 1] = sim.y + b.ry * sx + b.fy * sz - b.uy * .02;
		p.pos[i3 + 2] = sim.z + b.rz * sx + b.fz * sz - b.uz * .02;
		const pull = 3.2 + Math.random() * 2.2;
		p.vel[i3] = -b.ux * pull;
		p.vel[i3 + 1] = -b.uy * pull;
		p.vel[i3 + 2] = -b.uz * pull;
	}
}
function asphaltTexture() {
	const c = document.createElement("canvas");
	c.width = 256;
	c.height = 256;
	const g = c.getContext("2d")!;
	g.fillStyle = "#2c3442";
	g.fillRect(0, 0, 256, 256);
	const img = g.getImageData(0, 0, 256, 256);
	for (let i = 0; i < img.data.length; i += 16) {
		const n = (Math.random() * 28 | 0) - 12;
		img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
		img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
		img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n + 6));
	}
	g.putImageData(img, 0, 0);
	g.strokeStyle = "rgba(236,230,216,0.5)";
	g.lineWidth = 4;
	g.setLineDash([18, 16]);
	g.beginPath();
	g.moveTo(128, 0);
	g.lineTo(128, 256);
	g.stroke();
	g.setLineDash([]);
	g.strokeStyle = "rgba(243,239,230,0.72)";
	g.lineWidth = 3;
	g.beginPath();
	g.moveTo(16, 0);
	g.lineTo(16, 256);
	g.moveTo(240, 0);
	g.lineTo(240, 256);
	g.stroke();
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.RepeatWrapping;
	tex.repeat.set(1, 46);
	tex.anisotropy = 4;
	return tex;
}
function stepParticles(p: ReturnType<typeof buildParticles>, dt: number) {
	for (let i = 0; i < p.life.length; i++) {
		if (p.life[i] <= 0) continue;
		p.life[i] -= dt;
		const i3 = i * 3;
		p.pos[i3] += p.vel[i3] * dt;
		p.pos[i3 + 1] += p.vel[i3 + 1] * dt;
		p.pos[i3 + 2] += p.vel[i3 + 2] * dt;
	}
	p.geo.attributes.position.needsUpdate = true;
}
function mulberry(seed: number) {
	let a = seed;
	return () => {
		a |= 0;
		a = a + 1831565813 | 0;
		let t = Math.imul(a ^ a >>> 15, 1 | a);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
