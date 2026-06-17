/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import * as THREE from 'three';
import { GameStats, Weapon } from '../types';
import { audio } from './AudioEngine';

interface GameCanvasProps {
  stats: GameStats;
  weapon: Weapon;
  gameState: 'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER';
  isZoomed: boolean;
  onUpdateStats: (updater: (prev: GameStats) => GameStats) => void;
  onFireWeapon: () => void;
  onReloadComplete: () => void;
  onAddHitText: (text: string, isHeadshot: boolean, x: number, y: number) => void;
}

export interface GameCanvasHandle {
  fire: () => void;
  reload: () => void;
  triggerWaveStart: (wave: number) => void;
}

interface Enemy {
  id: number;
  type: 'soldier' | 'runner' | 'juggernaut';
  group: THREE.Group;
  headMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  helmetMesh?: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  speed: number;
  health: number;
  maxHealth: number;
  isDead: boolean;
  shattered: boolean;
  shatterParts: { mesh: THREE.Object3D; velocity: THREE.Vector3; rotVelocity: THREE.Vector3 }[];
  deathTimer: number;
  walkPhase: number;
  swingDirection: number;
  hasHelmet: boolean;
}

interface BulletTracer {
  line: THREE.Line;
  opacity: number;
  decaySpeed: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  colorType: 'blood' | 'spark' | 'scraps';
}

interface Projectile {
  id: number;
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  size: number;
  speed: number;
  isDead: boolean;
  glowPhase: number;
}

export const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(({
  stats,
  weapon,
  gameState,
  isZoomed,
  onUpdateStats,
  onFireWeapon,
  onReloadComplete,
  onAddHitText,
}, ref) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Use refs for fast updates during loop
  const stateRef = useRef({
    gameState,
    isZoomed,
    ammo: weapon.ammo,
    isReloading: false,
    wave: stats.wave,
    recoilY: 0,
    recoilX: 0,
    shaking: 0, // High-frequency zoom scope shake
    recoilTime: 0,
    weaponLevel: weapon.level,
  });

  // Track cursor position for reticle parallax and sway
  const mouseRef = useRef({ x: 0, y: 0, targetX: 0, targetY: 0 });

  // Scene references
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const enemiesRef = useRef<Enemy[]>([]);
  const projectilesRef = useRef<Projectile[]>([]);
  const tracersRef = useRef<BulletTracer[]>([]);
  const particlesRef = useRef<SparkParticle[]>([]);
  
  // Wave state
  const nextSpawnTimeRef = useRef<number>(0);
  const nextProjectileTimeRef = useRef<number>(0);
  const enemiesKilledInWaveRef = useRef<number>(0);
  const totalEnemiesInWaveRef = useRef<number>(5);
  const enemyIdCounter = useRef<number>(0);
  const projectileIdCounter = useRef<number>(0);

  // Sync state to refs to prevent recreating loop closure
  useEffect(() => {
    const prevLevel = stateRef.current.weaponLevel;
    stateRef.current.gameState = gameState;
    stateRef.current.isZoomed = isZoomed;
    stateRef.current.wave = stats.wave;
    stateRef.current.weaponLevel = weapon.level;

    // Trigger instant wave enemy count increase when weapon upgrades mid-wave
    if (gameState === 'PLAYING' && weapon.level > prevLevel) {
      const levelDiff = weapon.level - prevLevel;
      totalEnemiesInWaveRef.current += levelDiff * 4;
      nextSpawnTimeRef.current = Math.min(nextSpawnTimeRef.current, Date.now() + 600);
    }
  }, [gameState, isZoomed, stats.wave, weapon.level]);

  useEffect(() => {
    stateRef.current.ammo = weapon.ammo;
  }, [weapon.ammo]);

  // Expose fire and reload methods to the App parent
  useImperativeHandle(ref, () => ({
    fire() {
      shootWeapon();
    },
    reload() {
      if (stateRef.current.isReloading) return;
      stateRef.current.isReloading = true;
      audio.playReload();
      
      setTimeout(() => {
        stateRef.current.isReloading = false;
        onReloadComplete();
      }, weapon.reloadTime);
    },
    triggerWaveStart(wave: number) {
      enemiesKilledInWaveRef.current = 0;
      const weaponLevelBonus = (stateRef.current.weaponLevel - 1) * 4;
      totalEnemiesInWaveRef.current = 5 + wave * 3 + weaponLevelBonus;
      nextSpawnTimeRef.current = Date.now() + 1500; // Delay first spawn
      audio.playWaveStart();
    }
  }));

  // Initial THREE scene setup
  useEffect(() => {
    if (!containerRef.current || !canvasRef.current) return;

    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;

    // SCENE
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060813); // Cyber dark blue
    scene.fog = new THREE.FogExp2(0x060813, 0.02);
    sceneRef.current = scene;

    // CAMERA (Orthographic perspective hybrid for clean sniper nesting)
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
    // Camera sits high looking down at the crossroad corridor
    camera.position.set(0, 4, 15);
    camera.lookAt(0, 1.5, 0);
    cameraRef.current = camera;

    // RENDERER
    const renderer = new THREE.WebGLRenderer({ canvas: canvasRef.current, antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    // LIGHTS
    const ambientLight = new THREE.AmbientLight(0x1a223f, 1.2);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0x738aff, 2.0);
    dirLight.position.set(-10, 20, 10);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 40;
    const d = 15;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    scene.add(dirLight);

    // Spotlight pointing at active kill zone for dramatic lighting shadows
    const spotLight = new THREE.SpotLight(0xff0077, 3, 30, Math.PI / 4, 0.5, 1);
    spotLight.position.set(0, 12, 0);
    spotLight.target.position.set(0, 0, 0);
    scene.add(spotLight);
    scene.add(spotLight.target);

    // ENVIRONMENT / LEVEL GEOMETRY
    createLevelGeometry(scene);

    // RESIZE LISTENER
    const handleResize = () => {
      if (!containerRef.current || !cameraRef.current || !rendererRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };

    // Observers container sizing to adapt perfectly in AI Studio frames
    const resizeObserver = new ResizeObserver(() => {
      handleResize();
    });
    resizeObserver.observe(containerRef.current);

    // MOUSE EVENT LISTENERS (For Reticle Sway & Cam Parallax)
    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      // Normalize to -1 to 1 coordinates
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      
      mouseRef.current.targetX = x;
      mouseRef.current.targetY = y;
    };

    window.addEventListener('mousemove', handleMouseMove);

    // START ANIMATION LOOP
    let animationFrameId: number;
    let lastTime = performance.now();

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      
      const currentTime = performance.now();
      const delta = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      updateGame(delta);
      
      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
    };

    animate();

    // CLEANUP
    return () => {
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      window.removeEventListener('mousemove', handleMouseMove);
      
      // Cleanup Three resources
      enemiesRef.current.forEach(enemy => {
        scene.remove(enemy.group);
      });
      enemiesRef.current = [];

      projectilesRef.current.forEach(proj => {
        scene.remove(proj.mesh);
        proj.mesh.geometry.dispose();
        if (Array.isArray(proj.mesh.material)) {
          proj.mesh.material.forEach(m => m.dispose());
        } else {
          proj.mesh.material.dispose();
        }
      });
      projectilesRef.current = [];

      tracersRef.current = [];
      particlesRef.current = [];
      
      if (rendererRef.current) {
        rendererRef.current.dispose();
      }
    };
  }, []);

  // LEVEL BUILDER
  const createLevelGeometry = (scene: THREE.Scene) => {
    // 1. FLOOR (Stylized Grid Floor representing a high-security highway corridor)
    const floorGeo = new THREE.PlaneGeometry(100, 30);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0a0c1a,
      roughness: 0.7,
      metalness: 0.2,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    // Neon grid texture effect
    const gridHelper = new THREE.GridHelper(100, 50, 0x00f3ff, 0x1f2a4f);
    gridHelper.position.y = 0.01;
    gridHelper.material.opacity = 0.35;
    gridHelper.material.transparent = true;
    scene.add(gridHelper);

    // 2. DEFENSE BARRIER (Right Hand Side) - The target position the enemies walk toward
    const barrierGroup = new THREE.Group();
    barrierGroup.position.set(8.5, 0, 0);

    // Concrete Block
    const wallGeo = new THREE.BoxGeometry(1.5, 1.8, 12);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x222a3f,
      roughness: 0.9,
    });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.y = 0.9;
    wall.castShadow = true;
    wall.receiveShadow = true;
    barrierGroup.add(wall);

    // Neon Danger Line on the wall
    const glowGeo = new THREE.BoxGeometry(0.05, 0.2, 12);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xff0055 });
    const glowLine = new THREE.Mesh(glowGeo, glowMat);
    glowLine.position.set(-0.76, 1.0, 0);
    barrierGroup.add(glowLine);

    // Barbed wire metal frame (represented by stylized cylinders/grids)
    const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.5);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x4a5568, metalness: 0.9 });
    for (let z = -5; z <= 5; z += 2.5) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(-0.5, 2.0, z);
      barrierGroup.add(post);
    }

    scene.add(barrierGroup);

    // 3. BACKGROUND CRumbled SCENERY (To provide realistic spatial 3D parallax depth)
    // Left Watchtower spawning point
    const towerGeo = new THREE.BoxGeometry(4, 8, 4);
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x121727, roughness: 0.8 });
    const spawnTower = new THREE.Mesh(towerGeo, towerMat);
    spawnTower.position.set(-16, 2, -2);
    spawnTower.castShadow = true;
    scene.add(spawnTower);

    // Background blocky futuristic Skyscrapers with emitting windows
    const buildingGroup = new THREE.Group();
    buildingGroup.position.set(0, 0, -8);

    const bConfigs = [
      { w: 6, h: 25, d: 6, x: -18, z: -4, color: 0x0b101d },
      { w: 8, h: 35, d: 8, x: -10, z: -8, color: 0x090d18 },
      { w: 5, h: 20, d: 5, x: -2, z: -5, color: 0x0e1423 },
      { w: 10, h: 42, d: 10, x: 8, z: -10, color: 0x070b14 },
      { w: 7, h: 28, d: 7, x: 18, z: -6, color: 0x0a0f1d },
    ];

    bConfigs.forEach(conf => {
      const bGeo = new THREE.BoxGeometry(conf.w, conf.h, conf.d);
      const bMat = new THREE.MeshStandardMaterial({
        color: conf.color,
        roughness: 0.9,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(bGeo, bMat);
      mesh.position.set(conf.x, conf.h / 2 - 2, conf.z);
      buildingGroup.add(mesh);

      // Add a holographic cyber-beam above one of the tallest building
      if (conf.x === 8) {
        const beamGeo = new THREE.CylinderGeometry(0.2, 1.5, 40, 8, 1, true);
        const beamMat = new THREE.MeshBasicMaterial({
          color: 0x00ffcc,
          transparent: true,
          opacity: 0.12,
          side: THREE.BackSide,
        });
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.set(conf.x, conf.h + 10, conf.z);
        scene.add(beam);
      }
    });

    scene.add(buildingGroup);

    // Background horizontal road barrier representing a high speed distant grid
    const bgBarGeo = new THREE.BoxGeometry(60, 0.4, 0.4);
    const bgBarMat = new THREE.MeshBasicMaterial({ color: 0x09335a });
    const bgBar = new THREE.Mesh(bgBarGeo, bgBarMat);
    bgBar.position.set(0, 0.2, -6.5);
    scene.add(bgBar);
  };

  // ENEMY BUILDER (Humanoid skeleton mesh creation)
  const spawnEnemy = () => {
    const scene = sceneRef.current;
    if (!scene) return;

    const waveNum = stateRef.current.wave;
    
    // Choose enemy type with different attributes
    const rand = Math.random();
    let type: Enemy['type'] = 'soldier';
    let speed = 1.6 + waveNum * 0.15;
    let health = 45 + waveNum * 15;
    let colorHex = 0xff3b3b; // Crimson
    let hasHelmet = false;

    if (rand < 0.25) {
      type = 'runner'; // Fast, low health, slouched sprint
      speed = 2.4 + waveNum * 0.18;
      health = 25 + waveNum * 10;
      colorHex = 0xffa200; // Cyber Amber
    } else if (rand > 0.85) {
      type = 'juggernaut'; // Heavy armor, thick head/body, slow, helmet
      speed = 0.9 + waveNum * 0.08;
      health = 100 + waveNum * 35;
      colorHex = 0x8a2be2; // Biotech Purple
      hasHelmet = true;
    } else {
      // Standard Soldier
      if (Math.random() < 0.5) hasHelmet = true; // standard soldier might wear defense gear
    }

    const maxHealth = health;
    const enemyGroup = new THREE.Group();

    // 1. Core Body
    const bodyGeo = new THREE.CylinderGeometry(0.35, 0.25, 1.2, 8);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.7,
      metalness: 0.3,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.y = 1.4;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    enemyGroup.add(bodyMesh);

    // 2. Head (Target Area)
    const headGeo = new THREE.SphereGeometry(0.28, 12, 12);
    // Custom yellow/glowing texture styled face visor
    const headMat = new THREE.MeshStandardMaterial({
      color: 0x222633,
      roughness: 0.3,
    });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.name = 'head'; // CRITICAL identifier for collision logic
    headMesh.position.set(0, 0.95, 0); // Position relative to bodyMesh
    bodyMesh.add(headMesh);

    // Add bright glowing neon visor so head is clearly identifiable
    const visorGeo = new THREE.BoxGeometry(0.32, 0.08, 0.25);
    const visorMat = new THREE.MeshBasicMaterial({ color: 0x00f3ff });
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.05, 0.2); // Looking front (+z)
    headMesh.add(visor);

    // 3. Optional Helmet (Protective mesh sitting on head)
    let helmetMesh: THREE.Mesh | undefined;
    if (hasHelmet) {
      const helmetGeo = new THREE.SphereGeometry(0.33, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2);
      const helmetMat = new THREE.MeshStandardMaterial({
        color: 0x4a5568,
        metalness: 0.8,
        roughness: 0.4,
      });
      helmetMesh = new THREE.Mesh(helmetGeo, helmetMat);
      helmetMesh.name = 'helmet'; // CRITICAL target identifier
      helmetMesh.position.set(0, 0.08, 0);
      headMesh.add(helmetMesh);

      // Add a small spike or crest to make Juggernaut helmets look badass
      if (type === 'juggernaut') {
        const crestGeo = new THREE.BoxGeometry(0.06, 0.2, 0.4);
        const crestMat = new THREE.MeshStandardMaterial({ color: 0xff0055 });
        const crest = new THREE.Mesh(crestGeo, crestMat);
        crest.position.set(0, 0.32, 0);
        helmetMesh.add(crest);
      }
    }

    // 4. Arms & Legs (Simple robotic limbs)
    const limbMat = new THREE.MeshStandardMaterial({ color: 0x1f2430, metalness: 0.7 });
    const limbGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.8, 6);

    const leftArm = new THREE.Mesh(limbGeo, limbMat);
    leftArm.position.set(-0.55, 0.1, 0);
    bodyMesh.add(leftArm);

    const rightArm = new THREE.Mesh(limbGeo, limbMat);
    rightArm.position.set(0.55, 0.1, 0);
    bodyMesh.add(rightArm);

    const legGeo = new THREE.CylinderGeometry(0.1, 0.08, 0.9, 6);

    const leftLeg = new THREE.Mesh(legGeo, limbMat);
    leftLeg.position.set(-0.25, -0.9, 0);
    enemyGroup.add(leftLeg);

    const rightLeg = new THREE.Mesh(legGeo, limbMat);
    rightLeg.position.set(0.25, -0.9, 0);
    enemyGroup.add(rightLeg);

    // Initial spawn coords on the left (x = -15), walking right
    // Randomize depth slightly to prevent overlapping (z corridor width -4 to 3)
    const spawnZ = (Math.random() * 5.0) - 2.5;
    enemyGroup.position.set(-15, 0, spawnZ);

    // Slight rotation to look where they walk (Positive X is right side)
    // Rotate to face right (Y axis rotation of PI/2)
    enemyGroup.rotation.y = Math.PI / 2;

    scene.add(enemyGroup);

    enemiesRef.current.push({
      id: enemyIdCounter.current++,
      type,
      group: enemyGroup,
      headMesh,
      bodyMesh,
      helmetMesh,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      x: -15,
      y: 0,
      z: spawnZ,
      speed,
      health,
      maxHealth,
      isDead: false,
      shattered: false,
      shatterParts: [],
      deathTimer: 0,
      walkPhase: Math.random() * Math.PI * 2,
      swingDirection: 1,
      hasHelmet,
    });
  };

  // RAYCAST TARGET COLLISION (SNIPER SHOOT MECHANIC)
  const shootWeapon = () => {
    if (stateRef.current.gameState !== 'PLAYING') return;
    if (stateRef.current.isReloading) return;

    if (stateRef.current.ammo <= 0) {
      audio.playEmpty();
      return;
    }

    // Call fire trigger callback to sync react parent UI
    onFireWeapon();

    // Trigger gun audio
    audio.playShoot();

    // Create a physical recoiling camera vector
    stateRef.current.recoilY += weapon.recoil * 1.5;
    stateRef.current.recoilX += (Math.random() - 0.5) * weapon.recoil * 0.8;
    stateRef.current.recoilTime = 0.12;

    const camera = cameraRef.current;
    const scene = sceneRef.current;
    if (!camera || !scene) return;

    // Build ray from Center screen in full Zoom, or from normalized cursor position
    // If zoomed, we center precisely because there is a visual lens overlay reticle
    const mousePos = new THREE.Vector2();
    if (stateRef.current.isZoomed) {
      // Direct center sniped shoot, but adjust for hand sway/recoil
      mousePos.set(
        mouseRef.current.x + stateRef.current.recoilX,
        mouseRef.current.y + stateRef.current.recoilY
      );
    } else {
      // Dynamic free cursor shoot
      mousePos.set(mouseRef.current.x, mouseRef.current.y);
    }

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mousePos, camera);

    // Gather all target meshes (heads, helmets, bodies) from all alive enemies
    const targets: THREE.Object3D[] = [];
    const aliveEnemies = enemiesRef.current.filter(e => !e.isDead);

    aliveEnemies.forEach(e => {
      // Target body directly
      targets.push(e.bodyMesh);
      // Target head directly
      targets.push(e.headMesh);
      // Helmet directly if exists
      if (e.helmetMesh) targets.push(e.helmetMesh);
    });

    // Also add alive projectiles (energy orbs) as shooting targets!
    const activeProjectiles = projectilesRef.current.filter(p => !p.isDead);
    activeProjectiles.forEach(p => {
      targets.push(p.mesh);
    });

    const intersects = raycaster.intersectObjects(targets, true);

    let hitPoint = new THREE.Vector3().copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 50);
    let hitAnything = false;

    if (intersects.length > 0) {
      const hit = intersects[0];
      hitPoint.copy(hit.point);
      hitAnything = true;

      // Track down which enemy container or projectile owned the hit mesh
      let hitMesh = hit.object;
      let associatedEnemy: Enemy | null = null;
      let associatedProjectile: Projectile | null = null;

      // Check if we hit a projectile
      for (const p of activeProjectiles) {
        if (p.mesh.id === hitMesh.id) {
          associatedProjectile = p;
          break;
        }
      }

      if (associatedProjectile) {
        // Intercepted!
        associatedProjectile.isDead = true;
        scene.remove(associatedProjectile.mesh);
        createSparks(hitPoint, 'spark', 25); // Bright electrical sparkle
        audio.playHeadshot(); // satisfying high impact sound
        
        onUpdateStats(prev => ({
          ...prev,
          hits: prev.hits + 1,
          combo: prev.combo + 1,
          maxCombo: Math.max(prev.maxCombo, prev.combo + 1),
          score: prev.score + 150,
        }));

        trigger2DOverlayText("迎撃成功! (INTERCEPTED)", true, hitPoint);
      } else {
        // Bubble up to find our custom attributes
        for (const enemy of aliveEnemies) {
          if (enemy.group.getObjectById(hitMesh.id) || 
              enemy.bodyMesh.id === hitMesh.id || 
              enemy.headMesh.id === hitMesh.id ||
              (enemy.helmetMesh && enemy.helmetMesh.id === hitMesh.id)) {
            associatedEnemy = enemy;
            break;
          }
        }

        if (associatedEnemy) {
        const dmg = weapon.damage;
        let isHeadshot = false;
        let isHelmetHit = false;

        // Trace up to see if hit element is head/helmet
        let current: THREE.Object3D | null = hitMesh;
        while (current && current !== associatedEnemy.group) {
          if (current.name === 'head') {
            isHeadshot = true;
          }
          if (current.name === 'helmet') {
            isHelmetHit = true;
          }
          current = current.parent;
        }

        if (isHelmetHit && associatedEnemy.hasHelmet && associatedEnemy.helmetMesh) {
          // HELMET DEFECTED!
          audio.playReload(); // metallic clank sound
          createSparks(hit.point, 'spark', 15);
          
          // Helmet is blown off the head
          const helmetMesh = associatedEnemy.helmetMesh;
          associatedEnemy.headMesh.remove(helmetMesh);
          scene.add(helmetMesh);
          
          // Re-position helmet to absolute space and apply physical launch vector
          const worldPos = new THREE.Vector3();
          helmetMesh.getWorldPosition(worldPos);
          helmetMesh.position.copy(worldPos);
          helmetMesh.scale.set(1, 1, 1);

          associatedEnemy.shatterParts.push({
            mesh: helmetMesh,
            velocity: new THREE.Vector3((Math.random() - 0.5) * 4, 6 + Math.random() * 3, (Math.random() - 0.5) * 4),
            rotVelocity: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
          });

          associatedEnemy.hasHelmet = false;
          associatedEnemy.helmetMesh = undefined;
          
          // Half damage bypasses
          damageEnemy(associatedEnemy, Math.floor(dmg * 0.3), false, hit.point);
          trigger2DOverlayText("HELMET DECAYED", false, hit.point);
        } else if (isHeadshot) {
          // ONE HIT HEADSHOT OBLITERATION!
          damageEnemy(associatedEnemy, dmg * 3.5, true, hit.point);
        } else {
          // BODY SHOT
          damageEnemy(associatedEnemy, dmg, false, hit.point);
        }
      } else {
        // We hit debris or ground
        createSparks(hit.point, 'spark', 8);
      }
      }
    }

    // BUILD TRACER BEAM (3D yellow glowing direct streak)
    createTracer(raycaster.ray.origin, hitPoint);
  };

  // PROCESS DAMAGE & TRIGGERS
  const damageEnemy = (enemy: Enemy, dmg: number, isHeadshot: boolean, hitPoint: THREE.Vector3) => {
    if (enemy.isDead) return;

    enemy.health = Math.max(0, enemy.health - dmg);

    // Apply color flash feedback for instant gamer hit confirmation
    const flashMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const originalBodyMat = enemy.bodyMesh.material;
    const originalHeadMat = enemy.headMesh.material;
    
    enemy.bodyMesh.material = flashMaterial;
    enemy.headMesh.material = flashMaterial;

    setTimeout(() => {
      if (!enemy.isDead) {
        enemy.bodyMesh.material = originalBodyMat;
        enemy.headMesh.material = originalHeadMat;
      }
    }, 80);

    // Track statistics and triggers
    onUpdateStats(prev => {
      const nextHits = prev.hits + 1;
      const nextCombo = prev.combo + 1;
      const nextMaxCombo = Math.max(prev.maxCombo, nextCombo);
      return {
        ...prev,
        hits: nextHits,
        combo: nextCombo,
        maxCombo: nextMaxCombo,
      };
    });

    if (enemy.health <= 0) {
      killEnemy(enemy, isHeadshot, hitPoint);
    } else {
      // Impact juice sparks/blood
      createSparks(hitPoint, 'blood', 10);
      audio.playHit();
      trigger2DOverlayText(`-${Math.floor(dmg)}`, false, hitPoint);
    }
  };

  // OBLITERATE ENEMY (Death shatter / Score calculation)
  const killEnemy = (enemy: Enemy, isHeadshot: boolean, hitPoint: THREE.Vector3) => {
    enemy.isDead = true;
    audio.playHit();

    // Trigger specific feedback types
    if (isHeadshot) {
      audio.playHeadshot();
      createSparks(hitPoint, 'blood', 35);
      trigger2DOverlayText("HEADSHOT!", true, hitPoint);
    } else {
      createSparks(hitPoint, 'blood', 15);
      trigger2DOverlayText("KILLED", false, hitPoint);
    }

    // Trigger full physical limb separation (Custom shatter)
    shatterEnemyRobotics(enemy, isHeadshot);

    // Calculate score dynamically based on combo
    const basePoints = isHeadshot ? 150 : 50;
    const comboBoost = Math.max(1, Math.min(5, 1 + stats.combo * 0.1));
    const pointsEarned = Math.floor(basePoints * comboBoost);

    onUpdateStats(prev => {
      const updatedHeadshots = isHeadshot ? prev.headshots + 1 : prev.headshots;
      const updatedKills = prev.kills + 1;
      const newScore = prev.score + pointsEarned;
      
      return {
        ...prev,
        score: newScore,
        kills: updatedKills,
        headshots: updatedHeadshots,
      };
    });

    enemiesKilledInWaveRef.current++;
    
    // Check if the wave is fully cleared
    if (enemiesKilledInWaveRef.current >= totalEnemiesInWaveRef.current) {
      // Wave cleared check happens inside loop
    }
  };

  // PHYSICAL SHATTER SIMULATOR
  const shatterEnemyRobotics = (enemy: Enemy, isHeadshot: boolean) => {
    if (enemy.shattered) return;
    enemy.shattered = true;

    const scene = sceneRef.current;
    if (!scene) return;

    // We detach all limb sub meshes from parent grouping and inject them to Scene root
    // with random gravity explosion velocity vectors for realistic ragdoll shatter
    const partsToExplode: THREE.Mesh[] = [
      enemy.leftArm,
      enemy.rightArm,
      enemy.leftLeg,
      enemy.rightLeg,
      enemy.bodyMesh,
    ];

    if (!isHeadshot) {
      partsToExplode.push(enemy.headMesh);
    } else {
      // Head shot obliterates it entirely into bloody sparks
      enemy.headMesh.visible = false;
      
      // Spawn smaller random skull shards flying off
      const skullShardGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
      const skullShardMat = new THREE.MeshStandardMaterial({ color: 0x222a3f });
      for (let i = 0; i < 8; i++) {
        const shard = new THREE.Mesh(skullShardGeo, skullShardMat);
        const wPos = new THREE.Vector3();
        enemy.headMesh.getWorldPosition(wPos);
        shard.position.copy(wPos);
        scene.add(shard);
        
        enemy.shatterParts.push({
          mesh: shard,
          velocity: new THREE.Vector3((Math.random() - 0.5) * 5, 4 + Math.random() * 4, (Math.random() - 0.5) * 5),
          rotVelocity: new THREE.Vector3(Math.random() * 15, Math.random() * 15, Math.random() * 15),
        });
      }
    }

    partsToExplode.forEach(part => {
      // Gather current absolute world position/rotation before detaching
      const worldPos = new THREE.Vector3();
      const worldQuat = new THREE.Quaternion();
      
      part.getWorldPosition(worldPos);
      part.getWorldQuaternion(worldQuat);

      // Wipe out the mesh parenting chain
      if (part.parent) {
        part.parent.remove(part);
      }

      part.position.copy(worldPos);
      part.quaternion.copy(worldQuat);
      // Reset independent local scaling
      part.scale.set(1, 1, 1);

      scene.add(part);

      // Create explosive directional vector (headshot blows downward/backward, body blows upward)
      const forceX = (Math.random() - 0.3) * 5; // Tendency to blow to the right (the direction of shooting)
      const forceY = 3.0 + Math.random() * 6.0;
      const forceZ = (Math.random() - 0.5) * 4;

      enemy.shatterParts.push({
        mesh: part,
        velocity: new THREE.Vector3(forceX, forceY, forceZ),
        rotVelocity: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
      });
    });

    // Strip out remaining skeletal group from renderer
    scene.remove(enemy.group);
  };

  // SHOT TRACER EFFECT CREATOR
  const createTracer = (start: THREE.Vector3, end: THREE.Vector3) => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Glowing bullet line path
    const points = [
      new THREE.Vector3(start.x, start.y - 0.4, start.z), // Sit slightly lower to match scope sight offset
      end
    ];

    const tracerGeo = new THREE.BufferGeometry().setFromPoints(points);
    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xfff475,
      transparent: true,
      opacity: 0.9,
      linewidth: 4, // Note: WebGL restricts dynamic linewidth, but still looks clean
    });

    const line = new THREE.Line(tracerGeo, tracerMat);
    scene.add(line);

    tracersRef.current.push({
      line,
      opacity: 0.9,
      decaySpeed: 6.0, // Instantly fades out in ~0.15s
    });
  };

  // SPARK / BLOOD EMITTER
  const createSparks = (pos: THREE.Vector3, type: SparkParticle['colorType'], count: number) => {
    const scene = sceneRef.current;
    if (!scene) return;

    let particleColor = 0xff3b3b; // Crimson red blood
    let shapeSize = 0.05;

    if (type === 'spark') {
      particleColor = 0x00f3ff; // High tech sparking cyber energy
      shapeSize = 0.04;
    } else if (type === 'scraps') {
      particleColor = 0xffd700; // Gold debris
      shapeSize = 0.06;
    }

    const sparkGeo = new THREE.BoxGeometry(shapeSize, shapeSize, shapeSize);
    const sparkMat = new THREE.MeshBasicMaterial({ color: particleColor });

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(sparkGeo, sparkMat);
      mesh.position.copy(pos);
      scene.add(mesh);

      // Explode outwards radially
      const angle = Math.random() * Math.PI * 2;
      const verticalSpeed = (Math.random() * 4) + 1.5;
      const speed = Math.random() * 3.5;

      const velocity = new THREE.Vector3(
        Math.cos(angle) * speed,
        verticalSpeed,
        Math.sin(angle) * speed
      );

      const life = 0.4 + Math.random() * 0.4;
      
      particlesRef.current.push({
        mesh,
        velocity,
        life,
        maxLife: life,
        colorType: type,
      });
    }
  };

  // COMPUTE 2D TEXT COORDS REPRESENTATIONS FOR BULLET IMPACT DAMAGE FLOATING OVERLAYS
  const trigger2DOverlayText = (text: string, isHeadshot: boolean, worldPos: THREE.Vector3) => {
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!camera || !renderer) return;

    // Project 3D vector coordinates to normal 2D client window coordinates matching canvas layout
    const proj = worldPos.clone().project(camera);
    
    // Normalize to client coordinate percent
    const x = (proj.x * .5 + .5) * 100;
    const y = (-(proj.y * .5) + .5) * 100;

    onAddHitText(text, isHeadshot, x, y);
  };

  // CORE TICK LOOP ENGINE
  const updateGame = (delta: number) => {
    if (stateRef.current.gameState === 'PAUSED') return;

    const scene = sceneRef.current;
    if (!scene) return;

    // 1. RECOIL AND PARALLAX CALCULATE
    const mouse = mouseRef.current;
    // Dampen mouse move interpolation
    const ease = 0.12;
    mouse.x += (mouse.targetX - mouse.x) * ease;
    mouse.y += (mouse.targetY - mouse.y) * ease;

    // Decay gun shake and recoil
    if (stateRef.current.recoilY > 0) {
      stateRef.current.recoilY -= delta * 1.5;
      if (stateRef.current.recoilY < 0) stateRef.current.recoilY = 0;
    }
    if (stateRef.current.recoilX !== 0) {
      stateRef.current.recoilX *= 0.9;
    }

    // Add minute hand float sway only when scoped
    if (stateRef.current.isZoomed) {
      stateRef.current.shaking += delta * 12.0;
      // High precision sniper sway
      mouse.x += Math.sin(stateRef.current.shaking * 0.5) * 0.0012;
      mouse.y += Math.cos(stateRef.current.shaking * 0.8) * 0.0009;
    }

    // Reticle camera displacement (Slight tilt in line with cursor to feel heavily atmospheric)
    const camera = cameraRef.current;
    if (camera) {
      const targetCamZ = stateRef.current.isZoomed ? 11 : 15; // Zoom changes proximity perspective
      camera.position.x += ((mouse.x * 2.8) - camera.position.x) * 0.08;
      camera.position.y += ((4 + (mouse.y * 1.0) + stateRef.current.recoilY * 1.5) - camera.position.y) * 0.2;
      camera.position.z += (targetCamZ - camera.position.z) * 0.1;
      
      // Dynamic focal point tracking
      camera.lookAt(mouse.x * 2.5, 1.4 + stateRef.current.recoilY * 0.5, 0);

      // Dynamic FOV update
      const targetFOV = stateRef.current.isZoomed ? (50 / weapon.zoomLevel) : 50;
      if (Math.abs(camera.fov - targetFOV) > 0.1) {
        camera.fov += (targetFOV - camera.fov) * 0.15;
        camera.updateProjectionMatrix();
      }
    }

    // Ignore active level operations during Start menu screens
    if (stateRef.current.gameState === 'START') {
      return;
    }

    // 2. SPAWNING ENGINE FOR WAVES
    if (stateRef.current.gameState === 'PLAYING') {
      const now = Date.now();
      const wave = stateRef.current.wave;
      const totalWaveQuota = totalEnemiesInWaveRef.current;
      const totalSpawnedSoFar = enemiesRef.current.length;

      // Spawn if timing permits and we haven't hit the wave budget
      if (totalSpawnedSoFar < totalWaveQuota && now >= nextSpawnTimeRef.current) {
        spawnEnemy();
        // Spawns get progressively tighter each wave and level to ramp tension
        // 武器のレベルが上がるほど、敵をより速い間隔で出現させる (高密度化)
        const densityBonus = (stateRef.current.weaponLevel - 1) * 350;
        const baseInterval = Math.max(700, 3200 - wave * 250 - densityBonus);
        const stagger = Math.random() * 800 - 400;
        nextSpawnTimeRef.current = now + baseInterval + stagger;
      }

      // Check for full clear
      const aliveEnemiesCount = enemiesRef.current.filter(e => !e.isDead).length;
      const shatteredCount = enemiesRef.current.filter(e => e.shattered && e.shatterParts.length === 0).length;
      
      const waveFullyResolved = (enemiesKilledInWaveRef.current >= totalWaveQuota);
      
      if (waveFullyResolved && aliveEnemiesCount === 0) {
        // Safe check to ensure we clean visual remnants
        enemiesRef.current.forEach(enemy => scene.remove(enemy.group));
        enemiesRef.current = [];
        // Notify parent App component
        onUpdateStats(prev => ({ ...prev, wave: prev.wave + 1 }));
        // Delay next wave trigger
        stateRef.current.wave += 1;
        const weaponLevelBonus = (stateRef.current.weaponLevel - 1) * 4;
        totalEnemiesInWaveRef.current = 5 + stateRef.current.wave * 3 + weaponLevelBonus;
        enemiesKilledInWaveRef.current = 0;
        nextSpawnTimeRef.current = Date.now() + 3000;
        audio.playWaveStart();
      }

      // 2.2 SPAWNING ENGINE FOR ATTACKING PROJECTILES
      if (now >= nextProjectileTimeRef.current) {
        const aliveEnemies = enemiesRef.current.filter(e => !e.isDead);
        let startX = -15;
        let startY = 1.4;
        let startZ = (Math.random() * 5.0) - 2.5;

        if (aliveEnemies.length > 0) {
          const randomEnemy = aliveEnemies[Math.floor(Math.random() * aliveEnemies.length)];
          startX = randomEnemy.x;
          startY = 1.4; // Chest height
          startZ = randomEnemy.z;
        }

        // Target pointing towards base defense gate
        const targetX = 8.5;
        const targetY = 1.6;
        const targetZ = startZ;

        const startPos = new THREE.Vector3(startX, startY, startZ);
        const endPos = new THREE.Vector3(targetX, targetY, targetZ);
        const velocity = new THREE.Vector3().subVectors(endPos, startPos).normalize();
        
        // Speed scaling slightly based on wave num
        const baseSpeed = 4.2 + (wave * 0.4);

        // Neon glowing danger sphere
        const projGeo = new THREE.SphereGeometry(0.32, 12, 12);
        const projMat = new THREE.MeshBasicMaterial({
          color: 0xff1545,  // Danger Pink / Neon red
          transparent: true,
          opacity: 0.95,
        });
        const projMesh = new THREE.Mesh(projGeo, projMat);
        projMesh.position.copy(startPos);
        scene.add(projMesh);

        projectilesRef.current.push({
          id: projectileIdCounter.current++,
          mesh: projMesh,
          position: startPos,
          velocity,
          size: 0.32,
          speed: baseSpeed,
          isDead: false,
          glowPhase: Math.random() * Math.PI,
        });

        // Generation rate depends heavily on weapon level
        // Level 1: ~7-10s, Level 5: ~3-5.5s
        const levelMultiplier = Math.max(0.42, 1.0 - (stateRef.current.weaponLevel - 1) * 0.14);
        const baseInterval = (7000 + Math.random() * 3000) * levelMultiplier;
        nextProjectileTimeRef.current = now + baseInterval;
      }
    }

    // 3. ENEMIES WALK/PHYSICS CORE
    const enemies = enemiesRef.current;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const enemy = enemies[i];

      if (!enemy.isDead) {
        // ENEMY IS ALIVE - WALK ANIMATION
        enemy.x += enemy.speed * delta;
        enemy.group.position.x = enemy.x;

        // Bouncing walking math to oscillate limbs and hips
        enemy.walkPhase += delta * enemy.speed * 4.5;
        
        // Humanoid hips bobbing up & down
        enemy.group.position.y = enemy.y + Math.abs(Math.sin(enemy.walkPhase)) * 0.12;
        
        // Swing robotic limbs
        const swing = Math.sin(enemy.walkPhase) * 0.55;
        
        // Runner slouching posture
        if (enemy.type === 'runner') {
          enemy.bodyMesh.rotation.z = 0.35; // Leaning far forward
          enemy.leftArm.rotation.x = swing * 1.5;
          enemy.rightArm.rotation.x = -swing * 1.5;
        } else {
          enemy.bodyMesh.rotation.z = 0;
          enemy.leftArm.rotation.x = swing;
          enemy.rightArm.rotation.x = -swing;
        }

        enemy.leftLeg.rotation.x = -swing;
        enemy.rightLeg.rotation.x = swing;

        // Check if crossed defense line (X = 7.5 gets close to barrier mesh)
        if (enemy.x >= 7.5) {
          // Explode the base and take player armor HP
          audio.playBaseDamage();
          createSparks(new THREE.Vector3(7.5, 1.2, enemy.z), 'spark', 20);

          onUpdateStats(prev => {
            const nextHealth = Math.max(0, prev.health - (enemy.type === 'juggernaut' ? 35 : 15));
            return {
              ...prev,
              health: nextHealth,
              combo: 0 // Break player's multiplier chain
            };
          });

          // Instantly wipe enemy out without credits
          scene.remove(enemy.group);
          enemies.splice(i, 1);
        }
      } else {
        // ENEMY IS DEAD - SIMULATE SHATTER PHYSICS
        enemy.deathTimer += delta;

        // Process physics loops for limb parts shattered
        for (let j = enemy.shatterParts.length - 1; j >= 0; j--) {
          const part = enemy.shatterParts[j];
          
          // Apply gravity
          part.velocity.y -= 18.0 * delta; // standard fast gravity
          
          part.mesh.position.addScaledVector(part.velocity, delta);
          part.mesh.rotation.x += part.rotVelocity.x * delta;
          part.mesh.rotation.y += part.rotVelocity.y * delta;
          part.mesh.rotation.z += part.rotVelocity.z * delta;

          // Hit floor? Keep ground bouncing
          if (part.mesh.position.y < 0.12) {
            part.mesh.position.y = 0.12;
            
            if (part.velocity.y < -2.0) {
              part.velocity.y = -part.velocity.y * 0.4; // 40% bounce retention
              part.velocity.x *= 0.8;
              part.velocity.z *= 0.8;
              // Add a localized spark on hit floor
              if (Math.random() < 0.25) {
                createSparks(part.mesh.position, 'spark', 2);
              }
            } else {
              part.velocity.set(0, 0, 0);
              part.rotVelocity.set(0, 0, 0);
            }
          }
        }

        // Keep corpses for 3 seconds, then shrink them away smoothly
        if (enemy.deathTimer > 3.0) {
          let allCleared = true;
          enemy.shatterParts.forEach(part => {
            if (part.mesh.scale.x > 0.01) {
              allCleared = false;
              part.mesh.scale.multiplyScalar(0.92); // Shrink factor
            } else {
              scene.remove(part.mesh);
            }
          });

          if (allCleared) {
            enemy.shatterParts = [];
            enemies.splice(i, 1); // safe delete from array pool
          }
        }
      }
    }

    // 3b. PROJECTILES PHYSICS & COLLISIONS (Move and damage barrier)
    const activeProjs = projectilesRef.current;
    for (let i = activeProjs.length - 1; i >= 0; i--) {
      const p = activeProjs[i];
      if (p.isDead) continue;

      // Forward motion
      p.position.addScaledVector(p.velocity, p.speed * delta);
      p.mesh.position.copy(p.position);

      // Pulse glow effects
      p.glowPhase += delta * 10.0;
      const pulseScale = 1.0 + Math.sin(p.glowPhase) * 0.18;
      p.mesh.scale.set(pulseScale, pulseScale, pulseScale);

      // Collided with barrier / defense gate?
      if (p.position.x >= 8.3) {
        // Base damage trigger
        p.isDead = true;
        scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        if (Array.isArray(p.mesh.material)) {
          p.mesh.material.forEach(m => m.dispose());
        } else {
          p.mesh.material.dispose();
        }
        activeProjs.splice(i, 1);

        audio.playBaseDamage();
        createSparks(new THREE.Vector3(8.0, p.position.y, p.position.z), 'spark', 15);

        onUpdateStats(prev => {
          const nextHealth = Math.max(0, prev.health - 20); // 20 units base shield damage
          return {
            ...prev,
            health: nextHealth,
            combo: 0
          };
        });

        trigger2DOverlayText("エネルギー弾 被弾! (-20)", false, new THREE.Vector3(8.0, p.position.y, p.position.z));
      }
    }

    // 4. TRACERS LOOP
    const tracers = tracersRef.current;
    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i];
      t.opacity -= delta * t.decaySpeed;
      if (t.opacity <= 0) {
        scene.remove(t.line);
        t.line.geometry.dispose();
        if (Array.isArray(t.line.material)) {
          t.line.material.forEach(m => m.dispose());
        } else {
          t.line.material.dispose();
        }
        tracers.splice(i, 1);
      } else {
        const mat = t.line.material as THREE.LineBasicMaterial;
        mat.opacity = t.opacity;
      }
    }

    // 5. PROCESS SPARK PARTICLES
    const dParticles = particlesRef.current;
    for (let i = dParticles.length - 1; i >= 0; i--) {
      const p = dParticles[i];
      p.life -= delta;

      if (p.life <= 0) {
        scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        if (Array.isArray(p.mesh.material)) {
          p.mesh.material.forEach(m => m.dispose());
        } else {
          p.mesh.material.dispose();
        }
        dParticles.splice(i, 1);
      } else {
        p.velocity.y -= 9.8 * delta; // slower gravity for small dust
        p.mesh.position.addScaledVector(p.velocity, delta);
        
        // Scale down size towards end of life for neat dissolve
        const scale = p.life / p.maxLife;
        p.mesh.scale.set(scale, scale, scale);
      }
    }
  };

  return (
    <div 
      ref={containerRef} 
      className="relative w-full h-full select-none outline-none cursor-crosshair overflow-hidden"
      id="game-canvas-container"
    >
      <canvas 
        ref={canvasRef} 
        className="block w-full h-full"
        id="game-three-canvas"
      />
    </div>
  );
});

GameCanvas.displayName = 'GameCanvas';
