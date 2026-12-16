import * as THREE from 'three';

// Stage 1 placeholder: an empty scene proving the toolchain works.
// Flight physics, OSD and targets are added in later stages (see docs/game-design.md).
const app = document.getElementById('app') as HTMLElement;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a7c4);
const camera = new THREE.PerspectiveCamera(110, window.innerWidth / window.innerHeight, 0.1, 2000);
camera.position.set(0, 2, 5);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1000, 1000),
  new THREE.MeshBasicMaterial({ color: 0x4a6b3a }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop(() => renderer.render(scene, camera));
