import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------------------
// 1. LENIS SMOOTH SCROLL + GSAP SCROLLTRIGGER SYNC
// ---------------------------------------------------------------------------
let lenisInstance = null;

function initSmoothScrollAndGSAP() {
    const gsap = window.gsap;
    const ScrollTrigger = window.ScrollTrigger;
    const Lenis = window.Lenis;

    if (gsap && ScrollTrigger) {
        gsap.registerPlugin(ScrollTrigger);
    }

    if (!prefersReducedMotion && typeof Lenis === "function") {
        lenisInstance = new Lenis({
            duration: 1.15,
            easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
            smoothWheel: true,
            touchMultiplier: 1.4
        });

        if (gsap && ScrollTrigger) {
            lenisInstance.on("scroll", ScrollTrigger.update);
            gsap.ticker.add((time) => {
                lenisInstance.raf(time * 1000);
            });
            gsap.ticker.lagSmoothing(0);
        } else {
            const raf = (time) => {
                lenisInstance.raf(time);
                requestAnimationFrame(raf);
            };
            requestAnimationFrame(raf);
        }
    }

    if (gsap && !prefersReducedMotion) {
        const tl = gsap.timeline({ defaults: { ease: "power3.out", duration: 0.85 } });
        tl.from(".fz-status-pill", { y: 20, opacity: 0 })
          .from(".fz-hero-title", { y: 30, opacity: 0 }, "-=0.55")
          .from(".fz-hero-sub", { y: 18, opacity: 0 }, "-=0.55")
          .from(".fz-hero-desc", { y: 18, opacity: 0 }, "-=0.55")
          .from(".fz-cta-row", { y: 16, opacity: 0 }, "-=0.55")
          .from(".fz-3d-viewport-card", { scale: 0.92, opacity: 0, duration: 1 }, "-=0.75");

        if (ScrollTrigger) {
            gsap.utils.toArray(".telegram-banner, .filter-section, .catalog-section").forEach((section) => {
                gsap.from(section, {
                    y: 28,
                    opacity: 0,
                    duration: 0.75,
                    ease: "power2.out",
                    clearProps: "transform",
                    scrollTrigger: {
                        trigger: section,
                        start: "top 88%",
                        once: true
                    }
                });
            });
        }
    }
}

// ---------------------------------------------------------------------------
// 2. BACKGROUND FROZEVERSE PARTICLE ATMOSPHERE (#frozeverse-canvas)
// ---------------------------------------------------------------------------
function initBackgroundAtmosphere() {
    const canvas = document.getElementById("frozeverse-canvas");
    if (!canvas) return null;

    const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 120);
    camera.position.z = 24;

    const count = window.innerWidth < 768 ? 280 : 520;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    const palette = [
        new THREE.Color("#7be8ff"),
        new THREE.Color("#00e5ff"),
        new THREE.Color("#8b5cf6"),
        new THREE.Color("#ff2d95")
    ];

    for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 65;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 45;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 35;

        const c = palette[i % palette.length];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
        size: 0.18,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false
    });

    const particles = new THREE.Points(geometry, material);
    scene.add(particles);

    let mouseX = 0;
    let mouseY = 0;

    window.addEventListener("pointermove", (e) => {
        mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
        mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    }, { passive: true });

    window.addEventListener("resize", () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight, false);
    });

    return {
        render(elapsed) {
            if (!prefersReducedMotion) {
                particles.rotation.y = elapsed * 0.03 + mouseX * 0.08;
                particles.rotation.x = Math.sin(elapsed * 0.05) * 0.06 - mouseY * 0.06;
            }
            renderer.render(scene, camera);
        }
    };
}

// ---------------------------------------------------------------------------
// 3. INTERACTIVE 3D FROZEVERSE HERO MODEL (#frozeverse-hero-canvas)
// ---------------------------------------------------------------------------
function initHeroModel() {
    const canvas = document.getElementById("frozeverse-hero-canvas");
    const container = document.getElementById("fz-3d-viewport");
    if (!canvas || !container) return null;

    const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x030711, 0.03);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.25, 7.6);

    function resizeHero() {
        const rect = container.getBoundingClientRect();
        const w = Math.max(rect.width, 200);
        const h = Math.max(rect.height, 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
    }
    resizeHero();
    window.addEventListener("resize", resizeHero);

    // OrbitControls for smooth drag, zoom, and touch
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = false;
    controls.minDistance = 4.6;
    controls.maxDistance = 11.5;
    controls.autoRotate = !prefersReducedMotion;
    controls.autoRotateSpeed = 0.65;

    // Cinematic Lighting
    const ambient = new THREE.AmbientLight(0x88b4e6, 1.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0x00e5ff, 3.0);
    keyLight.position.set(5, 6, 5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0xff2d95, 18, 18);
    rimLight.position.set(-4.5, -2.5, 3.5);
    scene.add(rimLight);

    const topLight = new THREE.PointLight(0x8b5cf6, 16, 16);
    topLight.position.set(0, 5, -3);
    scene.add(topLight);

    const backLight = new THREE.PointLight(0x00ffff, 14, 14);
    backLight.position.set(0, 0, -4);
    scene.add(backLight);

    // Master Group
    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    // Procedural fallback group (shown while GLB loads or if GLB is unavailable)
    const fallbackGroup = new THREE.Group();
    coreGroup.add(fallbackGroup);

    // Outer Ice Crystal Shell
    const shellGeo = new THREE.IcosahedronGeometry(1.45, 1);
    const shellMat = new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        emissive: 0x062c49,
        emissiveIntensity: 0.65,
        roughness: 0.14,
        metalness: 0.25,
        transmission: 0.55,
        thickness: 1.2,
        transparent: true,
        opacity: 0.84,
        flatShading: true
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    fallbackGroup.add(shellMesh);

    // Cyber Wireframe Cage
    const wireGeo = new THREE.IcosahedronGeometry(1.62, 1);
    const wireMat = new THREE.MeshBasicMaterial({
        color: 0x9beeff,
        wireframe: true,
        transparent: true,
        opacity: 0.28
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    fallbackGroup.add(wireMesh);

    // Inner Glowing Energy Core
    const innerGeo = new THREE.OctahedronGeometry(0.76, 0);
    const innerMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x00e5ff,
        emissiveIntensity: 2.2,
        roughness: 0.1,
        metalness: 0.8
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    fallbackGroup.add(innerMesh);

    // Orbiting Holographic Cinema Rings
    const rings = [];
    const ringConfigs = [
        { radius: 2.15, tube: 0.032, color: 0x00e5ff, rotX: 1.15, rotY: 0.35 },
        { radius: 2.52, tube: 0.024, color: 0x8b5cf6, rotX: -0.85, rotY: 0.9 },
        { radius: 2.86, tube: 0.018, color: 0xff2d95, rotX: 0.45, rotY: -1.1 }
    ];

    ringConfigs.forEach((cfg) => {
        const rGeo = new THREE.TorusGeometry(cfg.radius, cfg.tube, 16, 84);
        const rMat = new THREE.MeshStandardMaterial({
            color: cfg.color,
            emissive: cfg.color,
            emissiveIntensity: 1.4,
            roughness: 0.2,
            metalness: 0.7
        });
        const rMesh = new THREE.Mesh(rGeo, rMat);
        rMesh.rotation.set(cfg.rotX, cfg.rotY, 0);
        fallbackGroup.add(rMesh);
        rings.push(rMesh);
    });

    // Orbiting Ice Shards
    const shardsGroup = new THREE.Group();
    const shardGeo = new THREE.TetrahedronGeometry(0.16, 0);
    const shardMat = new THREE.MeshStandardMaterial({
        color: 0x9beeff,
        emissive: 0x00aaff,
        emissiveIntensity: 0.9,
        roughness: 0.15,
        metalness: 0.5,
        flatShading: true
    });

    for (let i = 0; i < 14; i++) {
        const shard = new THREE.Mesh(shardGeo, shardMat);
        const angle = (i / 14) * Math.PI * 2;
        const dist = 2.2 + (i % 3) * 0.55;
        shard.position.set(
            Math.cos(angle) * dist,
            Math.sin(angle * 2) * 0.9,
            Math.sin(angle) * dist
        );
        shard.rotation.set(i, i * 0.5, 0);
        shardsGroup.add(shard);
    }
    fallbackGroup.add(shardsGroup);

    // Blender GLB Model Integration
    let glbModel = null;
    const glbParts = {
        ring1: null,
        ring2: null,
        ring3: null,
        core: null,
        cage: null,
        glass: null,
        moviePanels: null
    };

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
        "./3d/models/cinematic-portal.glb",
        (gltf) => {
            glbModel = gltf.scene;
            glbModel.scale.setScalar(1.08);
            glbModel.position.set(0, 0.15, 0);

            glbParts.ring1 = glbModel.getObjectByName("OrbitalRing_1");
            glbParts.ring2 = glbModel.getObjectByName("OrbitalRing_2");
            glbParts.ring3 = glbModel.getObjectByName("OrbitalRing_3");
            glbParts.core = glbModel.getObjectByName("Portal_InnerEnergyCore");
            glbParts.cage = glbModel.getObjectByName("Portal_EnergyCage");
            glbParts.glass = glbModel.getObjectByName("Portal_GlassShell");
            glbParts.moviePanels = glbModel.getObjectByName("MoviePanels_Group");

            fallbackGroup.visible = false;
            coreGroup.add(glbModel);
            console.log("Blender GLB model loaded successfully: cinematic-portal.glb");
        },
        undefined,
        (err) => {
            console.warn("GLB model unavailable, keeping procedural 3D portal:", err);
        }
    );

    // Subtle mouse parallax & burst state
    let pointerX = 0;
    let pointerY = 0;
    let burstEnergy = 0;
    let isHeroVisible = true;

    container.addEventListener("pointermove", (e) => {
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    }, { passive: true });

    if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(
            (entries) => {
                isHeroVisible = entries[0]?.isIntersecting ?? true;
            },
            { threshold: 0.05 }
        );
        io.observe(container);
    }

    function triggerBurst() {
        burstEnergy = 1.0;
    }

    container.addEventListener("dblclick", triggerBurst);

    return {
        triggerBurst,
        render(elapsed) {
            if (!isHeroVisible) return;

            if (burstEnergy > 0.001) {
                burstEnergy *= 0.94;
            } else {
                burstEnergy = 0;
            }

            if (!prefersReducedMotion) {
                coreGroup.position.y = Math.sin(elapsed * 1.4) * 0.12;
                coreGroup.rotation.x += (pointerY * 0.12 - coreGroup.rotation.x) * 0.05;
                coreGroup.rotation.z += (-pointerX * 0.08 - coreGroup.rotation.z) * 0.05;

                if (glbModel) {
                    const pulseScale = 1 + Math.sin(elapsed * 2.6) * 0.05 + burstEnergy * 0.28;
                    if (glbParts.core) {
                        glbParts.core.rotation.y = -elapsed * 0.7;
                        glbParts.core.scale.setScalar(pulseScale);
                    }
                    if (glbParts.cage) {
                        glbParts.cage.rotation.y = elapsed * 0.4;
                        glbParts.cage.rotation.z = elapsed * 0.25;
                    }
                    if (glbParts.glass) {
                        glbParts.glass.rotation.y = elapsed * 0.12;
                    }
                    if (glbParts.ring1) {
                        glbParts.ring1.rotation.z += 0.006 * (1 + burstEnergy * 6);
                        glbParts.ring1.scale.setScalar(1 + burstEnergy * 0.12);
                    }
                    if (glbParts.ring2) {
                        glbParts.ring2.rotation.y += 0.005 * (1 + burstEnergy * 6);
                        glbParts.ring2.scale.setScalar(1 + burstEnergy * 0.15);
                    }
                    if (glbParts.ring3) {
                        glbParts.ring3.rotation.x += 0.004 * (1 + burstEnergy * 6);
                        glbParts.ring3.scale.setScalar(1 + burstEnergy * 0.18);
                    }
                    if (glbParts.moviePanels) {
                        glbParts.moviePanels.rotation.y = elapsed * 0.18;
                    }
                } else {
                    shellMesh.rotation.y = elapsed * 0.25;
                    wireMesh.rotation.y = -elapsed * 0.18;
                    innerMesh.rotation.y = -elapsed * 0.9;
                    innerMesh.rotation.z = elapsed * 0.6;

                    const pulseScale = 1 + Math.sin(elapsed * 2.8) * 0.06 + burstEnergy * 0.35;
                    innerMesh.scale.setScalar(pulseScale);
                    innerMat.emissiveIntensity = 2.0 + burstEnergy * 3.5;

                    rings.forEach((ring, idx) => {
                        ring.rotation.z += (0.005 + idx * 0.003) * (1 + burstEnergy * 6);
                        ring.scale.setScalar(1 + burstEnergy * (0.14 + idx * 0.05));
                    });

                    shardsGroup.rotation.y = elapsed * 0.35;
                }
            }

            controls.update();
            renderer.render(scene, camera);
        }
    };
}

// ---------------------------------------------------------------------------
// 4. BOOTSTRAP & UI ACTIONS
// ---------------------------------------------------------------------------
function scrollToCatalog() {
    const target = document.querySelector(".filter-section") || document.querySelector(".catalog-section");
    if (!target) return;
    if (lenisInstance) {
        lenisInstance.scrollTo(target, { offset: -86 });
    } else {
        target.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth" });
    }
}

document.addEventListener("DOMContentLoaded", () => {
    initSmoothScrollAndGSAP();

    const bgScene = initBackgroundAtmosphere();
    const heroScene = initHeroModel();

    const btnExplore = document.getElementById("fz-btn-explore");
    const btnPulse = document.getElementById("fz-btn-pulse");
    const btnSkip = document.getElementById("fz-btn-skip");

    if (btnExplore) btnExplore.addEventListener("click", scrollToCatalog);
    if (btnSkip) btnSkip.addEventListener("click", scrollToCatalog);
    if (btnPulse && heroScene) {
        btnPulse.addEventListener("click", () => {
            heroScene.triggerBurst();
        });
    }

    const clock = new THREE.Clock();
    function animate() {
        requestAnimationFrame(animate);
        if (document.hidden) return;
        const elapsed = clock.getElapsedTime();
        if (bgScene) bgScene.render(elapsed);
        if (heroScene) heroScene.render(elapsed);
    }
    animate();
});
