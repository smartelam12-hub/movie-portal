import * as THREE from "three";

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

    if (gsap && !prefersReducedMotion && ScrollTrigger) {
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
// 3. BOOTSTRAP
// ---------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", () => {
    initSmoothScrollAndGSAP();

    const bgScene = initBackgroundAtmosphere();

    const clock = new THREE.Clock();
    function animate() {
        requestAnimationFrame(animate);
        if (document.hidden) return;
        const elapsed = clock.getElapsedTime();
        if (bgScene) bgScene.render(elapsed);
    }
    animate();
});
