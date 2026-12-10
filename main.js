
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { Octree } from 'three/addons/math/Octree.js';
import { Capsule } from 'three/addons/math/Capsule.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';


// ==========================================
// 1. CONFIGURACIÓN DEL PERSONAJE
// ==========================================

const eyeHeight = 1.6;
const radius = 0.22;
const walkSpeed = 2.4;
const gravity = 9.81;

const base = import.meta.env.BASE_URL;

// ==========================================
// 2. RENDERIZADO
// ==========================================

const renderer = new THREE.WebGLRenderer({
    antialias: false
});

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.8;

renderer.setSize(
    window.innerWidth,
    window.innerHeight
);

renderer.setClearColor(0xD6D6D6);

renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 1)
);

renderer.shadowMap.enabled = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

document.querySelector('#viewer')
    .appendChild(renderer.domElement);

// ==========================================
// 3. ESCENA
// ==========================================

const scene = new THREE.Scene();

// ==========================================
// 4. HDRI Y REFLEJOS
// ==========================================

const pmrem = new THREE.PMREMGenerator(renderer);

new RGBELoader()
    .setPath(`${base}hdr/`)
    .load('abandoned_garage_1k.hdr', (hdr) => {

        const envMap = pmrem
            .fromEquirectangular(hdr)
            .texture;

        scene.environment = envMap;

        hdr.dispose();
        pmrem.dispose();

    }, undefined, (error) => {
        console.error('Error cargando HDRI:', error);
        pmrem.dispose();
    });

// ==========================================
// 5. CÁMARA
// ==========================================

const camera = new THREE.PerspectiveCamera(
    65,
    window.innerWidth / window.innerHeight,
    0.04,
    1000
);

camera.position.set(4, 5, 11);
camera.lookAt(0, 1, 0);

// ==========================================
// 6. CONTROLES EN PRIMERA PERSONA
// ==========================================

const controls = new PointerLockControls(
    camera,
    renderer.domElement
);

const panel = document.querySelector('#panel');
const enter = document.querySelector('#enter');
const status = document.querySelector('#status');
const crosshair = document.querySelector('#crosshair');
const touchControls = document.querySelector('#touch-controls');
const exitTour = document.querySelector('#exit-tour');
const touchMode = matchMedia('(pointer: coarse)').matches ||
    !renderer.domElement.requestPointerLock;
const touchKeys = new Map();
const lookRotation = new THREE.Euler(0, 0, 0, 'YXZ');
let touchActive = false;
let lookPointer = null;
let lookX = 0;
let lookY = 0;

document.querySelector('#desktop-instructions').hidden = touchMode;
document.querySelector('#touch-instructions').hidden = !touchMode;

enter.addEventListener('click', () => {
    if (touchMode) {
        touchActive = true;
        panel.hidden = true;
        crosshair.hidden = false;
        touchControls.hidden = false;
        renderer.domElement.classList.add('touch-look');
        exitTour.focus();
        return;
    }

    controls.lock();
});

function showPanel() {
    touchActive = false;
    touchControls.hidden = true;
    renderer.domElement.classList.remove('touch-look');
    panel.hidden = false;
    crosshair.hidden = true;

    enter.textContent = 'Continuar recorrido';

    keys.clear();
    touchKeys.clear();
    lookPointer = null;
    enter.focus();
}

exitTour.addEventListener('click', showPanel);
controls.addEventListener('unlock', showPanel);

controls.addEventListener('lock', () => {
    panel.hidden = true;
    crosshair.hidden = false;
});

for (const button of touchControls.querySelectorAll('[data-key]')) {
    button.addEventListener('pointerdown', (event) => {
        if (!touchActive || event.button !== 0) return;

        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        touchKeys.set(event.pointerId, button.dataset.key);
    });

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, (event) => touchKeys.delete(event.pointerId));
    }
}

const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', (event) => {
    if (!touchActive || lookPointer !== null || event.button !== 0) return;

    canvas.setPointerCapture(event.pointerId);
    lookPointer = event.pointerId;
    lookX = event.clientX;
    lookY = event.clientY;
});

canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== lookPointer) return;

    lookRotation.setFromQuaternion(camera.quaternion);
    lookRotation.y -= (event.clientX - lookX) * 0.004;
    lookRotation.x = THREE.MathUtils.clamp(
        lookRotation.x - (event.clientY - lookY) * 0.004,
        -Math.PI / 2 + 0.01,
        Math.PI / 2 - 0.01
    );
    camera.quaternion.setFromEuler(lookRotation);
    lookX = event.clientX;
    lookY = event.clientY;
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (event) => {
        if (event.pointerId === lookPointer) lookPointer = null;
    });
}

document.addEventListener('pointerlockerror', () => {
    status.textContent =
        'No se pudo activar el ratón. Inténtalo nuevamente.';
});

// ==========================================
// 7. SISTEMA DE COLISIONES
// ==========================================

const world = new Octree();

const player = new Capsule(
    new THREE.Vector3(),
    new THREE.Vector3(),
    radius
);

const spawn = new THREE.Vector3();

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const movement = new THREE.Vector3();
const correction = new THREE.Vector3();

let verticalSpeed = 0;

// Colocar al personaje sobre el suelo

function placePlayer(ground) {

    player.start.copy(ground);
    player.start.y += radius + 0.015;

    player.end.copy(ground);
    player.end.y += eyeHeight;

    camera.position.copy(player.end);

    verticalSpeed = 0;
}

// ==========================================
// 8. TECLADO
// ==========================================

const keys = new Set();

const movementKeys = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight'
]);

window.addEventListener('keydown', (event) => {

    if (touchActive && event.code === 'Escape') {
        showPanel();
        return;
    }

    if (!controls.isLocked && !touchActive) return;

    if (!movementKeys.has(event.code)) return;

    event.preventDefault();

    keys.add(event.code);
});

window.addEventListener('keyup', (event) => {
    keys.delete(event.code);
});

window.addEventListener('blur', () => {
    keys.clear();
    touchKeys.clear();
    lookPointer = null;
});

function isMoving(key, arrow) {
    if (keys.has(key) || keys.has(arrow)) return true;

    for (const direction of touchKeys.values()) {
        if (direction === arrow) return true;
    }

    return false;
}

// ==========================================
// 9. TEXTURA DEL SUELO
// ==========================================

const texLoader = new THREE.TextureLoader();

const woodMap = texLoader.load(
    `${base}laminate_floor_diff_2k.jpg`,

    () => {

        woodMap.wrapS = THREE.RepeatWrapping;
        woodMap.wrapT = THREE.RepeatWrapping;

        woodMap.colorSpace = THREE.SRGBColorSpace;

        woodMap.anisotropy =
            renderer.capabilities.getMaxAnisotropy();

        const TILE_SIZE = 2;

        woodMap.repeat.set(
            60 / TILE_SIZE,
            60 / TILE_SIZE
        );
    }
);

// ==========================================
// 10. GEOMETRÍA DEL SUELO
// ==========================================

const groundGeometry = new THREE.PlaneGeometry(
    60,
    60,
    1,
    1
);

groundGeometry.rotateX(-Math.PI / 2);

const groundMaterial = new THREE.MeshStandardMaterial({
    map: woodMap,
    metalness: 0.3,
    roughness: 0.4,
    side: THREE.DoubleSide
});

const groundMesh = new THREE.Mesh(
    groundGeometry,
    groundMaterial
);

groundMesh.castShadow = false;
groundMesh.receiveShadow = true;

scene.add(groundMesh);

// ==========================================
// 11. ILUMINACIÓN ORIGINAL
// ==========================================

const coldLight = new THREE.DirectionalLight(
    0xff7e79,
    0.8
);

coldLight.position.set(-4, 7, 3);
coldLight.castShadow = true;

scene.add(coldLight);

const warmBounce = new THREE.PointLight(
    0x6eb6ff,
    0.6
);

warmBounce.position.set(4, 2, -3);

scene.add(warmBounce);

// ==========================================
// 12. CARGAR MODELO DE PARQUECOR
// ==========================================

const loader = new GLTFLoader();

loader.setMeshoptDecoder(MeshoptDecoder);
loader.setPath(base);

loader.load(

    'parque-optimizado.glb',

    (gltf) => {

        console.log('Modelo cargado correctamente');

        const mesh = gltf.scene;

        mesh.traverse((child) => {

            if (!child.isMesh) return;

            child.castShadow = true;
            child.receiveShadow = true;

            // Conservar los materiales originales

            const mats = Array.isArray(child.material)
                ? child.material
                : [child.material];

            for (const m of mats) {

                if (
                    !m.isMeshStandardMaterial &&
                    !m.isMeshPhysicalMaterial
                ) continue;

                m.metalness = 0.08;
                m.roughness = 0.3;
                m.envMapIntensity = 3;

                if (m.map) {
                    m.map.colorSpace =
                        THREE.SRGBColorSpace;
                }

                if (m.isMeshPhysicalMaterial) {
                    m.clearcoat = 0;
                    m.clearcoatRoughness = 0;
                }

                m.needsUpdate = true;
            }
        });

        // Posición original del modelo

        mesh.position.set(0, 0, -1);

        scene.add(mesh);

        // Actualizar transformaciones

        scene.updateMatrixWorld(true);

        // Crear colisiones del parque y del suelo

        world.fromGraphNode(groundMesh);

        // Punto de aparición

        const bounds = new THREE.Box3()
            .setFromObject(mesh);

        const center = bounds.getCenter(
            new THREE.Vector3()
        );

        const candidates = [
            new THREE.Vector3(
                center.x, 0, bounds.max.z + 2
            ),
            new THREE.Vector3(
                bounds.max.x + 2, 0, center.z
            ),
            new THREE.Vector3(4, 0, 11),
            new THREE.Vector3(0, 0, 8)
        ];

        let foundSpawn = false;

        for (const point of candidates) {

            if (Math.abs(point.x) > 29 ||
                Math.abs(point.z) > 29) continue;

            placePlayer(point);

            if (!world.capsuleIntersect(player)) {
                spawn.copy(point);
                foundSpawn = true;
                break;
            }
        }

        if (!foundSpawn) {
            status.textContent =
                'No se encontró un punto de partida libre.';
            return;
        }

        // Colocar la mirada hacia el parque

        camera.lookAt(
            center.x,
            camera.position.y,
            center.z
        );

        // Habilitar recorrido

        status.textContent = 'Modelo listo para explorar.';

        enter.disabled = false;
    },

    // Progreso de carga

    (xhr) => {

        if (xhr.total > 0) {

            const progress = Math.round(
                xhr.loaded / xhr.total * 100
            );

            status.textContent =
                `Cargando modelo 3D... ${progress}%`;

        } else {

            status.textContent =
                'Cargando modelo 3D...';

        }
    },

    // Error de carga

    (error) => {

        console.error(error);

        status.textContent =
            'Error al cargar el modelo del parque.';

    }
);

// ==========================================
// 13. MOVIMIENTO DEL PERSONAJE
// ==========================================

function movePlayer(delta) {

    const z = Number(isMoving('KeyW', 'ArrowUp')) -
        Number(isMoving('KeyS', 'ArrowDown'));

    const x = Number(isMoving('KeyD', 'ArrowRight')) -
        Number(isMoving('KeyA', 'ArrowLeft'));

    // Dirección de la cámara

    camera.getWorldDirection(forward);

    forward.y = 0;
    forward.normalize();

    right.crossVectors(forward, camera.up);
    right.normalize();

    // Movimiento horizontal

    movement.copy(forward)
        .multiplyScalar(z)
        .addScaledVector(right, x);

    movement.normalize();

    movement.multiplyScalar(
        walkSpeed * delta
    );

    // Gravedad

    verticalSpeed -= gravity * delta;

    movement.y = verticalSpeed * delta;

    // Mover personaje

    player.translate(movement);

    // Detectar y resolver colisiones

    for (let i = 0; i < 3; i++) {

        const collision = world.capsuleIntersect(player);

        if (!collision) break;

        player.translate(
            correction.copy(collision.normal)
                .multiplyScalar(collision.depth)
        );

        if (
            collision.normal.y > 0.5 &&
            verticalSpeed < 0
        ) {
            verticalSpeed = 0;
        }
    }

    // Evitar caídas fuera del escenario

    if (player.start.y < -3) {
        placePlayer(spawn);
    }

    // Actualizar cámara

    camera.position.copy(player.end);
}

// ==========================================
// 14. TAMAÑO DE PANTALLA
// ==========================================

window.addEventListener('resize', () => {

    camera.aspect =
        window.innerWidth / window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );
});

// ==========================================
// 15. BUCLE DE ANIMACIÓN
// ==========================================

let previousTime = performance.now();

renderer.setAnimationLoop((time) => {

    const delta = Math.min(
        0.05,
        Math.max(0, (time - previousTime) / 1000)
    );

    previousTime = time;

    if (controls.isLocked || touchActive) {

        for (let step = 0; step < 3; step++) {
            movePlayer(delta / 3);
        }
    }

    renderer.render(scene, camera);
});
