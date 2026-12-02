"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { backgroundVertex, backgroundFragment, lensFragment } from "./hero-shaders";
import styles from "@/app/landing.module.css";

export function HeroScene() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const hero = canvas?.parentElement?.parentElement;
    if (!canvas || !hero) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: window.innerWidth > 700, powerPreference: "low-power" }); }
    catch { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.name = "research-universe";
    const camera = new THREE.PerspectiveCamera(42, 1, .1, 100);
    camera.position.set(0, 0, 8.7);
    const uniforms = { uTime: { value: 0 }, uAspect: { value: 1 } };
    const backgroundGeometry = new THREE.PlaneGeometry(2, 2);
    const backgroundMaterial = new THREE.ShaderMaterial({ uniforms, vertexShader: backgroundVertex, fragmentShader: backgroundFragment, depthWrite: false, depthTest: false });
    const background = new THREE.Mesh(backgroundGeometry, backgroundMaterial);
    background.frustumCulled = false;
    background.renderOrder = -10;
    scene.add(background);
    const renderTarget = new THREE.WebGLRenderTarget(1, 1);
    const lensUniforms = { uScene: { value: renderTarget.texture }, uLens: { value: new THREE.Vector3(.5, .5, 0) }, uAspect: { value: 1 }, uRadius: { value: .06 } };
    const lensMaterial = new THREE.ShaderMaterial({ uniforms: lensUniforms, vertexShader: backgroundVertex, fragmentShader: lensFragment, depthWrite: false, depthTest: false });
    const lensScene = new THREE.Scene();
    const lensPlane = new THREE.Mesh(backgroundGeometry, lensMaterial);
    lensPlane.frustumCulled = false;
    lensScene.add(lensPlane);

    const scrollGroup = new THREE.Group();
    const universe = new THREE.Group();
    scrollGroup.add(universe);
    scene.add(scrollGroup);
    const positions = Array.from({ length: 88 }, (_, i) => {
      const angle = i * 2.399963;
      const y = 1 - (i / 87) * 2;
      const r = Math.sqrt(1 - y * y);
      return new THREE.Vector3(Math.cos(angle) * r * 2.65, y * 1.2, Math.sin(angle) * r * 1.65);
    });
    const nodeGeometry = new THREE.SphereGeometry(1, 16, 12);
    const nodeMaterial = new THREE.MeshPhysicalMaterial({ color: 0x73d9c2, emissive: 0x174ea6, emissiveIntensity: .55, metalness: .4, roughness: .18, clearcoat: 1 });
    const nodes = new THREE.InstancedMesh(nodeGeometry, nodeMaterial, positions.length);
    const matrix = new THREE.Object3D();
    positions.forEach((point, i) => {
      matrix.position.copy(point);
      matrix.scale.setScalar(i % 13 === 0 ? .12 : i % 5 === 0 ? .055 : .022);
      matrix.updateMatrix(); nodes.setMatrixAt(i, matrix.matrix);
      nodes.setColorAt(i, new THREE.Color(i % 4 === 0 ? 0xe5fff5 : 0x73d9c2));
    });
    universe.add(nodes);
    const edges: THREE.Vector3[] = [];
    positions.forEach((point, i) => {
      for (const offset of [7, 19]) {
        const end = positions[(i + offset) % positions.length];
        const mid = point.clone().add(end).multiplyScalar(.38);
        mid.z += .25;
        const curve = new THREE.QuadraticBezierCurve3(point, mid, end).getPoints(12);
        for (let j = 0; j < curve.length - 1; j++) edges.push(curve[j], curve[j + 1]);
      }
    });
    const edgeGeometry = new THREE.BufferGeometry().setFromPoints(edges);
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x73d9c2, transparent: true, opacity: .14, blending: THREE.AdditiveBlending, depthWrite: false });
    universe.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));
    const orbitGeometry = new THREE.TorusGeometry(2.2, .007, 6, 200);
    const orbitMaterial = new THREE.MeshBasicMaterial({ color: 0x73d9c2, transparent: true, opacity: .2, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 3; i++) {
      const orbit = new THREE.Mesh(orbitGeometry, orbitMaterial);
      orbit.rotation.set(.75 + i * .35, i * .65, i * .55);
      orbit.scale.set(1.2, .6, 1);
      universe.add(orbit);
    }
    const coreGeometry = new THREE.IcosahedronGeometry(.5, 1);
    const coreMaterial = new THREE.MeshPhysicalMaterial({ color: 0x174ea6, emissive: 0x16a6b6, emissiveIntensity: .5, metalness: .65, roughness: .1, clearcoat: 1 });
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    core.name = "knowledge-core";
    universe.add(core);
    const haloGeometry = new THREE.IcosahedronGeometry(.62, 1);
    const haloMaterial = new THREE.MeshBasicMaterial({ color: 0x73d9c2, wireframe: true, transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false });
    const halo = new THREE.Mesh(haloGeometry, haloMaterial);
    universe.add(halo);

    const pageGeometry = new THREE.BoxGeometry(.64, .86, .035);
    const pageMaterial = new THREE.MeshPhysicalMaterial({ color: 0x174ea6, emissive: 0x071a3d, metalness: .25, roughness: .15, clearcoat: 1, transparent: true, opacity: .83 });
    const pageEdgeGeometry = new THREE.EdgesGeometry(pageGeometry);
    const pageEdgeMaterial = new THREE.LineBasicMaterial({ color: 0x73d9c2, transparent: true, opacity: .5 });
    const rulePoints: THREE.Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      const y = .26 - i * .065;
      rulePoints.push(new THREE.Vector3(-.22, y, .021), new THREE.Vector3(i % 3 === 0 ? .08 : .22, y, .021));
    }
    const ruleGeometry = new THREE.BufferGeometry().setFromPoints(rulePoints);
    const pages = [[-1.45, .35, 1.0], [1.4, .1, .6], [.35, -.72, 1.45]].map(([x, y, z], i) => {
      const page = new THREE.Group();
      page.name = "floating-research-page";
      page.position.set(x, y, z);
      page.rotation.set(-.15 + i * .14, -.35 + i * .4, -.15 + i * .16);
      page.userData.baseY = y;
      page.userData.baseZRotation = page.rotation.z;
      page.add(new THREE.Mesh(pageGeometry, pageMaterial), new THREE.LineSegments(pageEdgeGeometry, pageEdgeMaterial), new THREE.LineSegments(ruleGeometry, pageEdgeMaterial));
      universe.add(page);
      return page;
    });
    scene.add(new THREE.AmbientLight(0x73d9c2, 2));
    const light = new THREE.PointLight(0xe5fff5, 25, 20);
    light.position.set(0, 3, 4); scene.add(light);
    const stars = new Float32Array(450 * 3);
    for (let i = 0; i < 450; i++) {
      stars[i * 3] = Math.sin(i * 17.3) * 7;
      stars[i * 3 + 1] = Math.cos(i * 9.7) * 3.5;
      stars[i * 3 + 2] = -2 - (i % 11) * .3;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(stars, 3));
    const starMaterial = new THREE.PointsMaterial({ color: 0x73d9c2, size: .014, transparent: true, opacity: .4, blending: THREE.AdditiveBlending, depthWrite: false });
    scene.add(new THREE.Points(starGeometry, starMaterial));

    let width = 1;
    let height = 1;
    let inView = true;
    let pointerX = 0;
    let pointerY = 0;
    const start = performance.now();
    function resize() {
      const bounds = hero!.getBoundingClientRect();
      width = Math.max(bounds.width, 1); height = Math.max(bounds.height, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height; camera.updateProjectionMatrix();
      uniforms.uAspect.value = camera.aspect;
      renderTarget.setSize(Math.round(width * renderer.getPixelRatio()), Math.round(height * renderer.getPixelRatio()));
      lensUniforms.uAspect.value = camera.aspect;
      lensUniforms.uRadius.value = 46 / height;
      const visibleWidth = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
      const scale = Math.min(visibleWidth / 7.2, 1.25);
      scrollGroup.scale.setScalar(scale);
      scrollGroup.position.y = width < 600 ? -.1 : -.05;
      render();
    }
    function render() {
      const time = (performance.now() - start) / 1000;
      uniforms.uTime.value = motion.matches ? 0 : time;
      if (!motion.matches) {
        universe.rotation.y += (pointerX * .16 + Math.sin(time * .12) * .22 - universe.rotation.y) * .035;
        universe.rotation.x += (pointerY * .1 + Math.sin(time * .18) * .06 - universe.rotation.x) * .035;
        core.rotation.set(time * .12, time * .2, 0);
        halo.rotation.set(-time * .08, time * .1, .2);
        coreMaterial.emissiveIntensity = .5 + Math.sin(time * .9) * .1;
        pages.forEach((page, i) => {
          page.position.y = page.userData.baseY + Math.sin(time * .65 + i * 2.1) * .075;
          page.rotation.z = page.userData.baseZRotation + Math.sin(time * .4 + i) * .045;
        });
      }
      const lensX = Number.parseFloat(hero!.style.getPropertyValue("--pointer-x"));
      const lensY = Number.parseFloat(hero!.style.getPropertyValue("--pointer-y"));
      if (Number.isFinite(lensX) && Number.isFinite(lensY)) {
        lensUniforms.uLens.value.x = lensX / width;
        lensUniforms.uLens.value.y = 1 - lensY / height;
      }
      const lensVisible = hero!.dataset.pointerActive === "true" && !motion.matches ? 1 : 0;
      lensUniforms.uLens.value.z += (lensVisible - lensUniforms.uLens.value.z) * .14;
      renderer.setRenderTarget(renderTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(lensScene, camera);
    }
    function move(event: PointerEvent) {
      if (motion.matches) return;
      const bounds = hero!.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / width;
      const y = 1 - (event.clientY - bounds.top) / height;
      pointerX = (x - .5) * 2; pointerY = (y - .5) * 2;
    }
    function leave() { pointerX = 0; pointerY = 0; }
    function setPlayback() {
      renderer.setAnimationLoop(!motion.matches && inView && !document.hidden ? render : null);
      render();
    }
    resize();
    hero.dataset.webglReady = "true";
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(hero);
    const visibility = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; setPlayback(); });
    visibility.observe(hero);
    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerleave", leave);
    hero.addEventListener("pointercancel", leave);
    motion.addEventListener("change", setPlayback);
    document.addEventListener("visibilitychange", setPlayback);
    const contextLost = (event: Event) => { event.preventDefault(); renderer.setAnimationLoop(null); delete hero.dataset.webglReady; };
    const contextRestored = () => { hero.dataset.webglReady = "true"; setPlayback(); };
    canvas.addEventListener("webglcontextlost", contextLost);
    canvas.addEventListener("webglcontextrestored", contextRestored);
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(universe.scale, { x: .55, y: .55, z: .55 }, { x: 1, y: 1, z: 1, duration: 2.4, ease: "expo.out" });
      gsap.fromTo(edgeMaterial, { opacity: 0 }, { opacity: .14, duration: 2, delay: .25 });
      pages.forEach((page, i) => {
        gsap.fromTo(page.position, { z: page.position.z + 3.5 }, { z: page.position.z, duration: 2.1, delay: .3 + i * .18, ease: "power3.out" });
        gsap.fromTo(page.scale, { x: .25, y: .25, z: .25 }, { x: 1, y: 1, z: 1, duration: 2, delay: .3 + i * .18, ease: "power3.out" });
      });
      gsap.to(camera.position, { z: 7.3, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 1.4 } });
      gsap.to(scrollGroup.rotation, { z: .28, y: .85, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 1.2 } });
      gsap.to(hero.querySelector("h1"), { yPercent: -12, opacity: .2, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: 1 } });
    }, hero);
    setPlayback();
    return () => {
      media.revert(); renderer.setAnimationLoop(null);
      sizeObserver.disconnect(); visibility.disconnect();
      hero.removeEventListener("pointermove", move); hero.removeEventListener("pointerleave", leave); hero.removeEventListener("pointercancel", leave);
      motion.removeEventListener("change", setPlayback); document.removeEventListener("visibilitychange", setPlayback);
      canvas.removeEventListener("webglcontextlost", contextLost); canvas.removeEventListener("webglcontextrestored", contextRestored);
      delete hero.dataset.webglReady;
      for (const resource of [backgroundGeometry, backgroundMaterial, nodeGeometry, nodeMaterial, edgeGeometry, edgeMaterial, orbitGeometry, orbitMaterial, coreGeometry, coreMaterial, haloGeometry, haloMaterial, pageGeometry, pageMaterial, pageEdgeGeometry, pageEdgeMaterial, ruleGeometry, starGeometry, starMaterial]) resource.dispose();
      lensMaterial.dispose(); renderTarget.dispose(); nodes.dispose(); renderer.dispose();
    };
  }, []);
  return <canvas ref={canvasRef} className={styles.heroCanvas} aria-hidden="true" />;
}
