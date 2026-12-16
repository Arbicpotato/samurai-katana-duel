/**
 * Samurai Showdown: Tekken-Grade 3D Combat Engine & Multi-Arena System
 * Three.js 3D duel arenas (Sakura Shrine, Volcano Cavern, Cyber Rooftop, Bamboo Forest),
 * Tekken-style muscular samurai anatomy, flowing cloth physics, layered ghost HP bars,
 * starburst hit sparks, procedural audio & instant QR loading.
 */

import * as THREE from './lib/three.module.js';

// Practice-bot difficulty. Times are in seconds.
//  blockChance : chance the bot reacts to one of your swings by blocking
//  parryChance : chance that a block is a *perfect* parry (staggers you)
//  react*      : reaction delay before the guard goes up (your hit lands ~0.11s after a swing)
//  attack*     : wait between its own swings
//  int*        : swing strength (damage = 15 + 0.8 * strength)
const BOT_LEVELS = {
  easy:   { blockChance: 0.12, parryChance: 0.00, reactMin: 0.05, reactMax: 0.09, attackMin: 2.0, attackMax: 3.4, intMin: 8,  intMax: 16, speed: 1.2 },
  normal: { blockChance: 0.30, parryChance: 0.05, reactMin: 0.04, reactMax: 0.09, attackMin: 1.3, attackMax: 2.4, intMin: 10, intMax: 22, speed: 1.5 },
  hard:   { blockChance: 0.55, parryChance: 0.15, reactMin: 0.03, reactMax: 0.08, attackMin: 0.8, attackMax: 1.5, intMin: 14, intMax: 28, speed: 1.9 }
};

// Health pool multiplier: 1 = original, 5 = fights last ~5x longer so the Ki / Special
// bar has time to charge. All damage is divided by this (the HP bars stay 0-100%).
const HP_POOL = 5;
const ROUND_SECONDS = 99;   // round timer
const BEST_OF_CHOICES = [1, 3, 5, 7, 9];

class SamuraiGame {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.clock = new THREE.Clock();

    // Game state
    this.state = 'LOBBY'; // 'LOBBY', 'COUNTDOWN', 'FIGHTING', 'ROUND_OVER'
    this.roundTime = ROUND_SECONDS;
    this.timerInterval = null;
    this.countdownInterval = null;
    this.practiceBotEnabled = false;
    // Match format: best of N rounds, first to ceil(N/2) round wins takes the match
    this.bestOf = 3;
    this.winsNeeded = 2;
    this.roundNumber = 1;
    this.matchOver = false;
    this.lastRoundDecided = false;
    try {
      const saved = parseInt(localStorage.getItem('katana_best_of'), 10);
      if (BEST_OF_CHOICES.includes(saved)) { this.bestOf = saved; this.winsNeeded = Math.ceil(saved / 2); }
    } catch (e) {}
    this.botLevel = 'normal';                  // 'easy' | 'normal' | 'hard'
    this.botAI = { attackCooldown: 1.5, guardCooldown: 0, sawAttack: false };
    this.prePauseState = null;                 // state to return to when resuming
    this.phoneConnected = { 1: false, 2: false }; // real phones only (not the AI bot)

    // Current Arena: 'sakura', 'volcano', 'cyber', 'bamboo'
    this.currentArena = 'sakura';
    this.arenaGroup = new THREE.Group();
    this.arenaParticles = null;
    this.arenaParticleVelocities = [];

    // Lighting refs for dynamic arena transitions
    this.ambientLight = null;
    this.keyLight = null;
    this.rimLightLeft = null;
    this.rimLightRight = null;

    // Players
    this.players = {
      1: {
        slot: 1,
        connected: false,
        name: 'Crimson Ronin',
        clan: 'crimson',
        armor: 'oni',
        blade: 'blood',
        stance: 'chudan',
        hp: 100,
        ghostHp: 100,
        maxHp: 100,
        ki: 0,
        wins: 0,
        isGuarding: false,
        isDashing: false,
        isStaggered: false,
        staggerTimer: 0,
        lastParryTime: 0,
        isJumping: false,
        jumpVy: 0,
        isCrouching: false,
        isKicking: false,
        kickTimer: 0,
        joystickInput: { x: 0, y: 0 },
        position: new THREE.Vector3(-3.2, 0, 0),
        targetX: -3.2,
        facing: 1,
        meshGroup: null,
        chestMesh: null,
        headMesh: null,
        sashMesh: null,
        katanaMesh: null,
        tipMarker: null,
        glowMesh: null,
        colors: null,
        targetKatanaRot: new THREE.Euler(0, 0, 0),
        isAttacking: false,
        attackProgress: 0,
        attackType: 'vertical',
        attackDamage: 20
      },
      2: {
        slot: 2,
        connected: false,
        name: 'Azure Bushi',
        clan: 'azure',
        armor: 'kabuto',
        blade: 'thunder',
        stance: 'jodan',
        hp: 100,
        ghostHp: 100,
        maxHp: 100,
        ki: 0,
        wins: 0,
        isGuarding: false,
        isDashing: false,
        isStaggered: false,
        staggerTimer: 0,
        lastParryTime: 0,
        isJumping: false,
        jumpVy: 0,
        isCrouching: false,
        isKicking: false,
        kickTimer: 0,
        joystickInput: { x: 0, y: 0 },
        position: new THREE.Vector3(3.2, 0, 0),
        targetX: 3.2,
        facing: -1,
        meshGroup: null,
        chestMesh: null,
        headMesh: null,
        sashMesh: null,
        katanaMesh: null,
        tipMarker: null,
        glowMesh: null,
        colors: null,
        targetKatanaRot: new THREE.Euler(0, 0, 0),
        isAttacking: false,
        attackProgress: 0,
        attackType: 'vertical',
        attackDamage: 20
      }
    };

    // Particles & FX
    this.particles = [];
    this.cameraShake = 0;
    this.timeDilation = 1.0;
    this.lightningTimer = 0;

    // WebSocket connection to server
    this.ws = null;

    this.init();
  }

  async init() {
    this.initThree();
    this.scene.add(this.arenaGroup);
    this.buildArena(this.currentArena);
    this.createSamurai(1);
    this.createSamurai(2);
    this.setupEventListeners();
    this.connectWebSocket();
    this.fetchServerInfo();

    // Start render loop
    this.animate();
  }

  initThree() {
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    this.camera.position.set(0, 2.7, 8.5);
    this.camera.lookAt(0, 1.5, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);

    // Dynamic Lighting Setup
    this.ambientLight = new THREE.AmbientLight(0x2d3250, 1.2);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xd4e2ff, 2.5);
    this.keyLight.position.set(5, 12, 6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 30;
    this.keyLight.shadow.camera.left = -8;
    this.keyLight.shadow.camera.right = 8;
    this.keyLight.shadow.camera.top = 8;
    this.keyLight.shadow.camera.bottom = -8;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLightLeft = new THREE.PointLight(0xff5522, 3.5, 15);
    this.rimLightLeft.position.set(-6, 2.5, -1);
    this.scene.add(this.rimLightLeft);

    this.rimLightRight = new THREE.PointLight(0x3388ff, 3.5, 15);
    this.rimLightRight.position.set(6, 2.5, -1);
    this.scene.add(this.rimLightRight);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  /* ------------------- MULTI-ARENA ENGINE ------------------- */
  switchArena(arenaKey) {
    if (this.currentArena === arenaKey) return;
    this.currentArena = arenaKey;

    // Clear old arena objects
    while (this.arenaGroup.children.length > 0) {
      const obj = this.arenaGroup.children[0];
      this.arenaGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    }

    if (this.arenaParticles) {
      this.scene.remove(this.arenaParticles);
      this.arenaParticles.geometry.dispose();
      this.arenaParticles.material.dispose();
      this.arenaParticles = null;
    }

    // Build the selected arena
    this.buildArena(arenaKey);

    // Update UI Badges
    const badgeNames = {
      sakura: '🌸 SAKURA SHRINE',
      volcano: '🌋 VOLCANO CAVERN',
      cyber: '⚡ CYBER ROOFTOP',
      bamboo: '🎋 BAMBOO FOREST'
    };
    const badge = document.getElementById('arena-name-badge');
    if (badge) badge.textContent = badgeNames[arenaKey] || 'ARENA';

    document.querySelectorAll('.arena-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.arena === arenaKey);
    });

    if (window.samuraiAudio) window.samuraiAudio.playGong();

    // Broadcast arena change to other connected devices
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'SELECT_ARENA', arena: arenaKey }));
    }
  }

  buildArena(arenaKey) {
    switch (arenaKey) {
      case 'volcano':
        this.buildVolcanoArena();
        break;
      case 'cyber':
        this.buildCyberArena();
        break;
      case 'bamboo':
        this.buildBambooArena();
        break;
      case 'sakura':
      default:
        this.buildSakuraArena();
        break;
    }
  }

  // ARENA 1: 🌸 Sakura Moonlit Shrine (Kyoto)
  buildSakuraArena() {
    this.scene.background = new THREE.Color(0x0c0d14);
    this.scene.fog = new THREE.FogExp2(0x0c0d14, 0.035);

    this.ambientLight.color.setHex(0x2d3250);
    this.keyLight.color.setHex(0xd4e2ff);
    this.rimLightLeft.color.setHex(0xff5522);
    this.rimLightRight.color.setHex(0x3388ff);

    // Platform
    const floorGeo = new THREE.CylinderGeometry(8, 8.5, 0.4, 32);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x241e19, roughness: 0.75, metalness: 0.1 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Gold inlaid circle
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(6.8, 7.1, 64),
      new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.25, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    this.arenaGroup.add(ring);

    // Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(3.5, 32, 32),
      new THREE.MeshBasicMaterial({ color: 0xfff6d6 })
    );
    moon.position.set(0, 10, -22);
    this.arenaGroup.add(moon);

    // Torii Gate
    this.addToriiGate();
    this.addStoneLanterns();

    // Cherry Blossom Petals Particle System
    this.setupPetalParticles();
  }

  addToriiGate() {
    const torii = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a1c14, roughness: 0.6 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });

    const pGeo = new THREE.CylinderGeometry(0.25, 0.3, 6, 16);
    const lp = new THREE.Mesh(pGeo, woodMat); lp.position.set(-4.5, 3, -4);
    const rp = new THREE.Mesh(pGeo, woodMat); rp.position.set(4.5, 3, -4);
    torii.add(lp, rp);

    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(11, 0.45, 0.6), woodMat);
    topBeam.position.set(0, 5.8, -4);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.15, 0.8), blackMat);
    cap.position.set(0, 6.05, -4);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.3, 0.35), woodMat);
    tie.position.set(0, 4.8, -4);

    torii.add(topBeam, cap, tie);
    this.arenaGroup.add(torii);
  }

  addStoneLanterns() {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.9 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });

    [-6.5, 6.5].forEach(x => {
      const lantern = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 0.4, 6), stoneMat);
      base.position.y = 0.2;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.4, 6), stoneMat);
      post.position.y = 1.0;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.6), glowMat);
      box.position.y = 1.8;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.4, 6), stoneMat);
      roof.position.y = 2.2;
      lantern.add(base, post, box, roof);
      lantern.position.set(x, 0, -2);
      this.arenaGroup.add(lantern);
    });
  }

  setupPetalParticles() {
    const count = 180;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    this.arenaParticleVelocities = [];

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 18;
      pos[i * 3 + 1] = Math.random() * 8 + 1;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 12;
      this.arenaParticleVelocities.push({
        y: -(Math.random() * 0.02 + 0.012),
        x: Math.random() * 0.015 + 0.005,
        z: (Math.random() - 0.5) * 0.01
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffb3c6';
    ctx.beginPath();
    ctx.ellipse(16, 16, 12, 6, Math.PI / 4, 0, Math.PI * 2);
    ctx.fill();

    const mat = new THREE.PointsMaterial({
      size: 0.28,
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });

    this.arenaParticles = new THREE.Points(geom, mat);
    this.scene.add(this.arenaParticles);
  }

  // ARENA 2: 🌋 Volcanic Magma Cavern (Mount Fuji Infernal)
  buildVolcanoArena() {
    this.scene.background = new THREE.Color(0x1a0604);
    this.scene.fog = new THREE.FogExp2(0x1a0604, 0.045);

    this.ambientLight.color.setHex(0x5a1a12);
    this.keyLight.color.setHex(0xffaa44);
    this.rimLightLeft.color.setHex(0xff2200);
    this.rimLightRight.color.setHex(0xff7700);

    // Dark Basalt Platform
    const floorGeo = new THREE.CylinderGeometry(8, 8.8, 0.5, 24);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x181515, roughness: 0.9, metalness: 0.2 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.25;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Glowing Lava Surface beneath
    const lavaGeo = new THREE.PlaneGeometry(50, 50);
    const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff3b00, side: THREE.DoubleSide });
    const lava = new THREE.Mesh(lavaGeo, lavaMat);
    lava.rotation.x = -Math.PI / 2;
    lava.position.y = -1.2;
    this.arenaGroup.add(lava);

    // Obsidian Spikes
    [-6, -4, 4, 6].forEach((x, idx) => {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(0.8 + idx * 0.2, 5 + idx, 5),
        new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3, metalness: 0.8 })
      );
      spire.position.set(x, 2, -5 - idx);
      this.arenaGroup.add(spire);
    });

    // Rising Fiery Embers
    const count = 220;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    this.arenaParticleVelocities = [];

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 16;
      pos[i * 3 + 1] = Math.random() * 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 12;
      this.arenaParticleVelocities.push({
        y: Math.random() * 0.04 + 0.02,
        x: (Math.random() - 0.5) * 0.015,
        z: (Math.random() - 0.5) * 0.015
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.18,
      color: 0xffaa00,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending
    });

    this.arenaParticles = new THREE.Points(geom, mat);
    this.scene.add(this.arenaParticles);
  }

  // ARENA 3: ⚡ Neo-Tokyo Cyber Rooftop (Tekken / Cyberpunk)
  buildCyberArena() {
    this.scene.background = new THREE.Color(0x060c14);
    this.scene.fog = new THREE.FogExp2(0x060c14, 0.04);

    this.ambientLight.color.setHex(0x1a2e40);
    this.keyLight.color.setHex(0x70d8ff);
    this.rimLightLeft.color.setHex(0x00f0ff);
    this.rimLightRight.color.setHex(0xff007f);

    // Industrial Wet Helipad Platform
    const floorGeo = new THREE.CylinderGeometry(8.2, 8.5, 0.4, 32);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x111620, roughness: 0.25, metalness: 0.85 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Glowing Cyan Helipad Ring
    const neonRing = new THREE.Mesh(
      new THREE.RingGeometry(6.6, 6.9, 64),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, side: THREE.DoubleSide })
    );
    neonRing.rotation.x = -Math.PI / 2;
    neonRing.position.y = 0.01;
    this.arenaGroup.add(neonRing);

    // Background Skyscraper Silhouettes with glowing windows
    [-8, -4, 0, 4, 8].forEach((x, idx) => {
      const bldg = new THREE.Mesh(
        new THREE.BoxGeometry(3.5, 14 + idx * 2, 3),
        new THREE.MeshStandardMaterial({ color: 0x090e17, roughness: 0.5, metalness: 0.7 })
      );
      bldg.position.set(x * 1.5, 4, -12);
      this.arenaGroup.add(bldg);
    });

    // Rain Particle System
    const count = 350;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    this.arenaParticleVelocities = [];

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 20;
      pos[i * 3 + 1] = Math.random() * 10;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 14;
      this.arenaParticleVelocities.push({
        y: -(Math.random() * 0.18 + 0.14),
        x: -0.02,
        z: 0
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.12,
      color: 0x70d8ff,
      transparent: true,
      opacity: 0.65
    });

    this.arenaParticles = new THREE.Points(geom, mat);
    this.scene.add(this.arenaParticles);
  }

  // ARENA 4: 🎋 Misty Bamboo Forest (Ghost of Tsushima)
  buildBambooArena() {
    this.scene.background = new THREE.Color(0x08130e);
    this.scene.fog = new THREE.FogExp2(0x08130e, 0.04);

    this.ambientLight.color.setHex(0x183424);
    this.keyLight.color.setHex(0xc2edd4);
    this.rimLightLeft.color.setHex(0x10b981);
    this.rimLightRight.color.setHex(0x34d399);

    // Mossy Stone Platform
    const floorGeo = new THREE.CylinderGeometry(8, 8.5, 0.4, 32);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x1f2b23, roughness: 0.9, metalness: 0.1 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Segmented Bamboo Stalks
    const bambooMat = new THREE.MeshStandardMaterial({ color: 0x2e6f40, roughness: 0.6 });
    for (let i = 0; i < 35; i++) {
      const angle = (i / 35) * Math.PI * 2;
      const dist = 7.5 + (i % 3) * 1.5;
      const bx = Math.cos(angle) * dist;
      const bz = Math.sin(angle) * dist;

      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 10, 8), bambooMat);
      stalk.position.set(bx, 5, bz);
      this.arenaGroup.add(stalk);
    }

    // Drifting Firefly Particles
    const count = 120;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    this.arenaParticleVelocities = [];

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 16;
      pos[i * 3 + 1] = Math.random() * 5 + 0.5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 12;
      this.arenaParticleVelocities.push({
        y: (Math.random() - 0.5) * 0.01,
        x: (Math.random() - 0.5) * 0.015,
        z: (Math.random() - 0.5) * 0.015
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.22,
      color: 0x34d399,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending
    });

    this.arenaParticles = new THREE.Points(geom, mat);
    this.scene.add(this.arenaParticles);
  }

  /* ------------------- TEKKEN-GRADE SAMURAI MODEL RIGGING ------------------- */
  createSamurai(slot) {
    const p = this.players[slot];
    const group = new THREE.Group();
    group.position.copy(p.position);
    if (p.facing < 0) {
      group.rotation.y = Math.PI;
    }

    // Clan Theme Colors
    const clanColors = {
      crimson: { armor: 0x991b1b, trim: 0xd4af37, cloth: 0x18181b, glow: 0xff3b30 },
      azure:   { armor: 0x1e40af, trim: 0xe2e8f0, cloth: 0x0f172a, glow: 0x38bdf8 },
      shadow:  { armor: 0x2e1065, trim: 0xa855f7, cloth: 0x0a0a0a, glow: 0xc084fc },
      jade:    { armor: 0x064e3b, trim: 0xf59e0b, cloth: 0x06281e, glow: 0x34d399 }
    };

    const colors = clanColors[p.clan] || clanColors.crimson;

    const armorMat = new THREE.MeshStandardMaterial({
      color: colors.armor,
      roughness: 0.35,
      metalness: 0.65
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: colors.trim,
      roughness: 0.25,
      metalness: 0.9
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: colors.cloth,
      roughness: 0.85,
      metalness: 0.05
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xdca882,
      roughness: 0.6
    });

    // TEKKEN MUSCULAR TORSO (Sculpted Pectorals & Abs)
    const torsoGroup = new THREE.Group();
    torsoGroup.position.y = 1.35;

    // Left & Right Pectoral Chest Plates
    [-0.22, 0.22].forEach(x => {
      const pecGeo = new THREE.BoxGeometry(0.38, 0.42, 0.28);
      const pec = new THREE.Mesh(pecGeo, armorMat);
      pec.position.set(x, 0.32, 0.16);
      pec.rotation.y = x > 0 ? -0.1 : 0.1;
      pec.castShadow = true;
      torsoGroup.add(pec);
    });

    // 6-Pack Abdominal Armor Segments
    for (let r = 0; r < 3; r++) {
      [-0.18, 0.18].forEach(x => {
        const abGeo = new THREE.BoxGeometry(0.32, 0.2, 0.22);
        const ab = new THREE.Mesh(abGeo, armorMat);
        ab.position.set(x, 0.05 - r * 0.22, 0.14);
        ab.castShadow = true;
        torsoGroup.add(ab);
      });
    }

    // Spine and back plate
    const backGeo = new THREE.BoxGeometry(0.82, 0.95, 0.32);
    const back = new THREE.Mesh(backGeo, clothMat);
    back.position.set(0, 0.1, -0.1);
    torsoGroup.add(back);

    // Gold Dragon Crest on Chest Center
    const crestGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.06, 16);
    const crest = new THREE.Mesh(crestGeo, trimMat);
    crest.rotation.x = Math.PI / 2;
    crest.position.set(0, 0.34, 0.32);
    torsoGroup.add(crest);

    group.add(torsoGroup);
    p.chestMesh = torsoGroup;

    // FLOWING HAORI SASH / BELT TAILS (Animated cloth physics)
    const sashGroup = new THREE.Group();
    sashGroup.position.set(0, 1.0, -0.22);

    [-0.18, 0.18].forEach(x => {
      const sashGeo = new THREE.BoxGeometry(0.18, 0.95, 0.04);
      const sash = new THREE.Mesh(sashGeo, armorMat);
      sash.position.set(x, -0.45, 0);
      sash.rotation.x = 0.2;
      sashGroup.add(sash);
    });
    group.add(sashGroup);
    p.sashMesh = sashGroup;

    // TEKKEN SHOULDER PAULDRONS (Spiked Sode with Gold Trim)
    [-0.58, 0.58].forEach(x => {
      const sodeGroup = new THREE.Group();
      sodeGroup.position.set(x, 1.72, 0);

      const mainPlate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.65, 0.52), armorMat);
      mainPlate.castShadow = true;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 6), trimMat);
      spike.position.set(0, 0.38, 0);
      spike.rotation.z = x > 0 ? -0.4 : 0.4;

      sodeGroup.add(mainPlate, spike);
      sodeGroup.rotation.z = x > 0 ? -0.22 : 0.22;
      group.add(sodeGroup);
    });

    // TEKKEN MUSCULAR ARMS & GAUNTLETS (Jin Kazama style rivets)
    [-0.45, 0.45].forEach(x => {
      // Bicep
      const bicep = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.42, 8), skinMat);
      bicep.position.set(x, 1.35, 0.05);
      group.add(bicep);

      // Gauntlet / Kote
      const kote = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.45, 0.22), armorMat);
      kote.position.set(x, 0.98, 0.15);
      group.add(kote);
    });

    // NECK & HEAD
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.22, 8), skinMat);
    neck.position.y = 1.95;
    group.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 16), skinMat);
    head.position.y = 2.15;
    head.castShadow = true;
    group.add(head);
    p.headMesh = head;

    // Build Helmet / Mask
    this.buildTekkenHelmet(head, p.armor, colors, armorMat, trimMat);

    // LEGS & GREAVES (Tabi Boots & Suneate)
    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.35, 0.52), clothMat);
    waist.position.y = 0.88;
    group.add(waist);

    [-0.24, 0.24].forEach(x => {
      // Thigh
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.5, 8), clothMat);
      thigh.position.set(x, 0.62, 0);
      // Shin greaves (Suneate)
      const greave = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.55, 8), armorMat);
      greave.position.set(x, 0.24, 0.04);
      greave.castShadow = true;
      group.add(thigh, greave);
    });

    // TEKKEN KATANA RIG (Handle, Habaki, Tsuba, Curved Blade, Glow, Tip)
    const katanaRig = new THREE.Group();
    katanaRig.position.set(0.25, 1.45, 0.4);

    // Tsuka Handle with Kashira Pommel
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.48, 8),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.85 })
    );
    handle.rotation.x = Math.PI / 2;
    katanaRig.add(handle);

    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), trimMat);
    pommel.position.z = -0.24;
    katanaRig.add(pommel);

    // Tsuba Circular Guard
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 16), trimMat);
    tsuba.position.z = 0.24;
    katanaRig.add(tsuba);

    // Hamon Curved Steel Blade
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.07, 1.45),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.12, metalness: 0.98 })
    );
    blade.position.z = 1.0;
    blade.castShadow = true;
    katanaRig.add(blade);

    // Elemental Glow Aura
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.09, 1.44),
      new THREE.MeshBasicMaterial({ color: colors.glow, transparent: true, opacity: 0.55 })
    );
    glow.position.z = 1.0;
    katanaRig.add(glow);

    // Tip Marker
    const tipMarker = new THREE.Object3D();
    tipMarker.position.z = 1.72;
    katanaRig.add(tipMarker);

    group.add(katanaRig);

    // Scabbard (Saya)
    const saya = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.035, 1.35, 8),
      new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 })
    );
    saya.position.set(-0.45, 0.9, -0.1);
    saya.rotation.set(0.3, 0.1, -0.6);
    group.add(saya);

    this.scene.add(group);

    p.meshGroup = group;
    p.katanaMesh = katanaRig;
    p.tipMarker = tipMarker;
    p.glowMesh = glow;
    p.colors = colors;
  }

  buildTekkenHelmet(headMesh, armorType, colors, armorMat, trimMat) {
    if (armorType === 'oni') {
      // Demonic Oni Mask with glowing eyes and curved horns (Yoshimitsu style)
      [-0.2, 0.2].forEach(x => {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 8), trimMat);
        horn.position.set(x, 0.32, 0.1);
        horn.rotation.set(-0.35, 0, x > 0 ? -0.45 : 0.45);
        headMesh.add(horn);

        // Glowing red demon eye slit
        const eye = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.03, 0.05),
          new THREE.MeshBasicMaterial({ color: 0xff0033 })
        );
        eye.position.set(x * 0.6, 0.04, 0.28);
        headMesh.add(eye);
      });

      // Menpo faceplate with golden tusks
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.2), armorMat);
      mask.position.set(0, -0.05, 0.2);
      [-0.1, 0.1].forEach(x => {
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 6), trimMat);
        tusk.position.set(x, -0.06, 0.28);
        tusk.rotation.x = Math.PI;
        headMesh.add(tusk);
      });
      headMesh.add(mask);

    } else if (armorType === 'kabuto') {
      // Grand Shogun Kabuto (Jin Kazama style crescent)
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 16, 16, 0, Math.PI * 2, 0, Math.PI / 2),
        armorMat
      );
      dome.position.y = 0.1;
      headMesh.add(dome);

      const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 24, Math.PI), trimMat);
      crescent.position.set(0, 0.36, 0.24);
      crescent.rotation.x = Math.PI / 2;
      headMesh.add(crescent);

      const shikoro = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.45, 0.28, 12, 1, true, -Math.PI * 0.8, Math.PI * 1.6),
        armorMat
      );
      shikoro.position.set(0, -0.05, -0.05);
      headMesh.add(shikoro);

    } else if (armorType === 'kasa') {
      // Ronin Kasa Straw Hat
      const kasa = new THREE.Mesh(
        new THREE.ConeGeometry(0.72, 0.24, 20),
        new THREE.MeshStandardMaterial({ color: 0xb5894b, roughness: 0.95 })
      );
      kasa.position.y = 0.28;
      headMesh.add(kasa);

    } else {
      // Cyber Shinobi Visor
      const visor = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.1, 0.15),
        new THREE.MeshBasicMaterial({ color: colors.glow })
      );
      visor.position.set(0, 0.04, 0.26);
      headMesh.add(visor);
    }
  }

  updateWarriorVisuals(slot, profile) {
    const p = this.players[slot];
    p.name = profile.name || p.name;
    p.clan = profile.clan || p.clan;
    p.armor = profile.armor || p.armor;
    p.blade = profile.blade || p.blade;
    p.stance = profile.stance || p.stance;

    if (p.meshGroup) this.scene.remove(p.meshGroup);
    this.createSamurai(slot);

    document.getElementById(`p${slot}-name`).textContent = p.name;
    document.getElementById(`p${slot}-card-name`).textContent = p.name;
    document.getElementById(`p${slot}-card-clan`).textContent = p.clan.toUpperCase();
  }

  /* ------------------- COMBAT & MOTION LOGIC ------------------- */
  handleKatanaMotion(slot, motion) {
    const p = this.players[slot];
    if (!p || p.isStaggered) return;

    const degToRad = Math.PI / 180;
    const pitch = (motion.beta || 0) * degToRad;
    const roll = (motion.gamma || 0) * degToRad;
    const yaw = (motion.alpha || 0) * degToRad;

    const rotX = THREE.MathUtils.clamp(pitch - 0.5, -1.4, 1.4);
    const rotY = THREE.MathUtils.clamp(-roll, -1.2, 1.2);
    const rotZ = THREE.MathUtils.clamp(-yaw * 0.4, -1.0, 1.0);

    p.targetKatanaRot.set(rotX, rotY, rotZ);
    if (p.stance === 'jodan') p.targetKatanaRot.x -= 0.6;
    else if (p.stance === 'waki') p.targetKatanaRot.x += 0.5;
  }

  // Shows the last action received from each phone, and explains when it is being ignored
  noteInput(data) {
    let label = data.type === 'KATANA_SWING' ? 'SWING' : String(data.action || '').toUpperCase();
    if (data.type === 'PLAYER_ACTION') {
      if (label === 'JOYSTICK' || label === 'MOVE_FORWARD' || label === 'MOVE_BACKWARD') return;
      if (label === 'GUARD' && !data.value) return; // button release
    }
    if (!label) return;
    this.lastInputs = this.lastInputs || { 1: '-', 2: '-' };
    this.lastInputs[data.slot] = label;
    const mon = document.getElementById('input-monitor');
    if (mon) {
      const bot = this.practiceBotEnabled;
      mon.textContent = bot ? `P1 ▸ ${this.lastInputs[1]}` : `P1 ▸ ${this.lastInputs[1]}    P2 ▸ ${this.lastInputs[2]}`;
      mon.classList.remove('hidden');
      mon.classList.add('flash');
      clearTimeout(this._monT);
      this._monT = setTimeout(() => mon.classList.remove('flash'), 500);
    }
    if (this.isInputBlocked()) {
      const now = performance.now();
      if (now - (this._toastAt || 0) < 2500) return;
      this._toastAt = now;
      const reason = this.state === 'LOBBY' ? 'Duel not started - press START BATTLE (or Practice vs AI)'
        : this.state === 'COUNTDOWN' ? 'Get ready - inputs unlock when the countdown ends'
        : 'Game is paused - resume to play';
      const toast = document.getElementById('lock-toast');
      if (toast) {
        toast.textContent = `Phone input received but ignored: ${reason}`;
        toast.classList.remove('hidden');
        clearTimeout(this._toastT);
        this._toastT = setTimeout(() => toast.classList.add('hidden'), 2500);
      }
    }
  }

  // Input is ignored in the lobby, during the 3-2-1 countdown and while paused
  isInputBlocked() {
    return this.state === 'LOBBY' || this.state === 'COUNTDOWN' || this.state === 'PAUSED';
  }

  handleKatanaSwing(slot, swing) {
    const p = this.players[slot];
    if (!p || p.isStaggered || p.isAttacking) return;
    if (this.isInputBlocked()) return;

    const intensity = swing.intensity || 1.0;
    const swingType = swing.swingType || 'vertical';

    p.isAttacking = true;
    p.attackProgress = 0;
    p.attackType = swingType;
    p.attackDamage = Math.round(15 + Math.min(30, intensity * 0.8));

    if (window.samuraiAudio) window.samuraiAudio.playSwing(intensity / 30);
    this.executeSlash(slot, swingType, intensity);
  }

  handlePlayerAction(slot, action, value) {
    const p = this.players[slot];
    if (!p || p.isStaggered) return;

    if (this.isInputBlocked()) {
      // Still let "release" inputs through so nothing gets stuck after a pause
      if (action === 'joystick') p.joystickInput = { x: 0, y: 0 };
      else if (action === 'guard' && !value) p.isGuarding = false;
      else if (action === 'crouch' && !value) p.isCrouching = false;
      return;
    }

    if (action === 'joystick') {
      p.joystickInput = value || { x: 0, y: 0 };
      if (p.joystickInput.y < -0.55 && !p.isJumping && !p.isCrouching) {
        p.isJumping = true;
        p.jumpVy = 0.17;
        if (window.samuraiAudio) window.samuraiAudio.playSwing(0.4, 1.6);
      }
      if (p.joystickInput.y > 0.45 && !p.isJumping) {
        p.isCrouching = true;
      } else if (p.joystickInput.y <= 0.35) {
        p.isCrouching = false;
      }
    } else if (action === 'jump') {
      if (!p.isJumping && !p.isCrouching) {
        p.isJumping = true;
        p.jumpVy = 0.17;
        if (window.samuraiAudio) window.samuraiAudio.playSwing(0.4, 1.6);
      }
    } else if (action === 'crouch') {
      p.isCrouching = !!value;
    } else if (action === 'move_forward') {
      p.targetX += p.facing * 0.45;
    } else if (action === 'move_backward') {
      p.targetX -= p.facing * 0.45;
    } else if (action === 'guard') {
      p.isGuarding = !!value;
      if (p.isGuarding) {
        p.lastParryTime = performance.now();
        p.targetKatanaRot.set(-0.2, p.facing * 0.8, 0.4);
      }
    } else if (action === 'kick') {
      this.executeKick(slot);
    } else if (action === 'special') {
      if (p.ki >= 100) {
        p.ki = 0;
        this.executeUltimateMove(slot);
      }
    }

    p.targetX = THREE.MathUtils.clamp(p.targetX, -5.5, 5.5);
  }

  executeSlash(slot, swingType, intensity) {
    const attacker = this.players[slot];
    const defenderSlot = slot === 1 ? 2 : 1;
    const defender = this.players[defenderSlot];

    attacker.ki = Math.min(100, attacker.ki + 18);
    this.updateHudBars();
    this.spawnSlashArc(attacker, swingType);

    const distance = Math.abs(attacker.position.x - defender.position.x);
    const inHitRange = distance < 2.5;

    setTimeout(() => {
      if (this.state !== 'FIGHTING') return;

      if (inHitRange && defender.isAttacking && Math.abs(attacker.attackProgress - defender.attackProgress) < 0.5) {
        this.triggerBladeClash(attacker, defender);
        return;
      }

      if (inHitRange && !defender.isDashing) {
        // Jump evasion
        if (defender.isJumping && defender.position.y > 0.55 && swingType !== 'vertical') {
          this.showCombatFloatingText(defender.position.x, 'JUMP EVADED!', '#38bdf8');
          if (window.samuraiAudio) window.samuraiAudio.playSwing(0.3, 1.8);
          return;
        }

        // Crouch evasion
        if (defender.isCrouching && swingType === 'horizontal') {
          this.showCombatFloatingText(defender.position.x, 'DUCKED!', '#38bdf8');
          if (window.samuraiAudio) window.samuraiAudio.playSwing(0.3, 1.8);
          return;
        }

        // Perfect Parry check
        const now = performance.now();
        if (defender.isGuarding && (now - defender.lastParryTime) < 320) {
          this.triggerParry(defender, attacker);
          return;
        }

        if (defender.isGuarding) {
          // Blocked
          const blockedDmg = Math.round(attacker.attackDamage * 0.2);
          defender.hp = Math.max(0, defender.hp - blockedDmg / HP_POOL);
          this.spawnSparks((attacker.position.x + defender.position.x) / 2, 1.4, 0, 0xffaa00, 20);
          if (window.samuraiAudio) window.samuraiAudio.playBladeClash(0.8);
          this.sendHaptic(defenderSlot, 'parry', defender.hp, defender.ki, 'Blocked Attack!');
          this.sendHaptic(slot, 'swing', attacker.hp, attacker.ki, 'Enemy Blocked!');
          this.showCombatFloatingText(defender.position.x, 'BLOCKED!', '#f59e0b');
        } else {
          // Direct Hit!
          const isCrit = intensity > 40;
          const finalDamage = isCrit ? attacker.attackDamage + 15 : attacker.attackDamage;
          defender.hp = Math.max(0, defender.hp - finalDamage / HP_POOL);

          // Tekken Starburst Sparks
          this.spawnSparks(defender.position.x, 1.4, 0, attacker.colors.glow, 40);
          this.applyCameraShake(isCrit ? 0.38 : 0.2);

          if (window.samuraiAudio) window.samuraiAudio.playHit(isCrit);

          defender.targetX += attacker.facing * 0.6;
          defender.targetX = THREE.MathUtils.clamp(defender.targetX, -5.5, 5.5);

          this.sendHaptic(slot, 'hit', attacker.hp, attacker.ki, isCrit ? 'CRITICAL SLASH!' : 'HIT!');
          this.sendHaptic(defenderSlot, 'damage', defender.hp, defender.ki, 'DAMAGE TAKEN!');
          this.showCombatFloatingText(defender.position.x, isCrit ? `CRITICAL -${finalDamage}!` : `-${finalDamage}`, isCrit ? '#ef4444' : '#ffffff');

          if (defender.hp <= 0) {
            this.handleKnockout(slot, defenderSlot);
          }
        }
        this.updateHudBars();
      }
    }, 110);

    setTimeout(() => {
      attacker.isAttacking = false;
      attacker.attackProgress = 0;
    }, 380);
  }

  executeKick(slot) {
    const attacker = this.players[slot];
    const defenderSlot = slot === 1 ? 2 : 1;
    const defender = this.players[defenderSlot];
    const dist = Math.abs(attacker.position.x - defender.position.x);

    attacker.isKicking = true;
    attacker.kickTimer = 0.3;

    if (dist < 2.2) {
      if (defender.isJumping && defender.position.y > 0.4) {
        this.showCombatFloatingText(defender.position.x, 'JUMP EVADED!', '#38bdf8');
        return;
      }

      if (defender.isGuarding) {
        defender.isGuarding = false;
        defender.isStaggered = true;
        defender.staggerTimer = 1.0;
        this.showCombatFloatingText(defender.position.x, 'GUARD BROKEN!', '#e11d48');
        if (window.samuraiAudio) window.samuraiAudio.playHit(true);
        this.sendHaptic(defenderSlot, 'damage', defender.hp, defender.ki, 'GUARD BROKEN!');
        this.sendHaptic(slot, 'hit', attacker.hp, attacker.ki, 'GUARD SMASHED!');
      } else {
        const kickDmg = 12;
        defender.hp = Math.max(0, defender.hp - kickDmg / HP_POOL);
        this.showCombatFloatingText(defender.position.x, `KICK -${kickDmg}`, '#ec4899');
        if (window.samuraiAudio) window.samuraiAudio.playHit(false);
        this.sendHaptic(defenderSlot, 'damage', defender.hp, defender.ki, 'KICKED!');
        this.sendHaptic(slot, 'hit', attacker.hp, attacker.ki, 'KICK CONNECTED!');
        if (defender.hp <= 0) {
          this.handleKnockout(slot, defenderSlot);
        }
      }
      defender.targetX += attacker.facing * 0.9;
      defender.targetX = THREE.MathUtils.clamp(defender.targetX, -5.5, 5.5);
      this.updateHudBars();
    }
  }

  triggerBladeClash(p1, p2) {
    const midX = (p1.position.x + p2.position.x) / 2;
    this.spawnSparks(midX, 1.5, 0, 0xffffff, 55);
    this.applyCameraShake(0.45);

    if (window.samuraiAudio) {
      window.samuraiAudio.playBladeClash(1.6);
      window.samuraiAudio.playTaiko(true);
    }

    this.timeDilation = 0.2;
    setTimeout(() => { this.timeDilation = 1.0; }, 300);

    p1.targetX -= p1.facing * 0.4;
    p2.targetX -= p2.facing * 0.4;

    this.sendHaptic(1, 'clash', p1.hp, p1.ki, 'BLADE CLASH!');
    this.sendHaptic(2, 'clash', p2.hp, p2.ki, 'BLADE CLASH!');
    this.showCombatFloatingText(midX, 'BLADE CLASH!', '#38bdf8');
  }

  triggerParry(defender, attacker) {
    const midX = (defender.position.x + attacker.position.x) / 2;
    this.spawnSparks(midX, 1.45, 0, 0x38bdf8, 60);
    this.applyCameraShake(0.38);

    if (window.samuraiAudio) window.samuraiAudio.playParry();

    attacker.isStaggered = true;
    attacker.staggerTimer = 1.2;
    attacker.isAttacking = false;
    defender.ki = 100;
    this.updateHudBars();

    this.sendHaptic(defender.slot, 'parry', defender.hp, defender.ki, '⚡ PERFECT PARRY! ⚡');
    this.sendHaptic(attacker.slot, 'damage', attacker.hp, attacker.ki, 'PARRIED & STAGGERED!');
    this.showCombatFloatingText(midX, '⚡ PERFECT PARRY! ⚡', '#38bdf8');
  }

  executeUltimateMove(slot) {
    const attacker = this.players[slot];
    const defenderSlot = slot === 1 ? 2 : 1;
    const defender = this.players[defenderSlot];

    this.showBanner(`${attacker.name.toUpperCase()} UNLEASHES DRAGON SLASH!`, '奥義');
    if (window.samuraiAudio) {
      window.samuraiAudio.playGong();
      window.samuraiAudio.playSwing(2.0);
    }
    this.applyCameraShake(0.55);

    setTimeout(() => {
      const dist = Math.abs(attacker.position.x - defender.position.x);
      if (dist < 4.0) {
        const ultDamage = 45;
        defender.hp = Math.max(0, defender.hp - ultDamage / HP_POOL);
        this.spawnSparks(defender.position.x, 1.5, 0, attacker.colors.glow, 80);
        if (window.samuraiAudio) window.samuraiAudio.playHit(true);

        this.sendHaptic(slot, 'hit', attacker.hp, attacker.ki, 'DRAGON SLASH LANDED!');
        this.sendHaptic(defenderSlot, 'damage', defender.hp, defender.ki, 'OBLITERATED BY SPECIAL!');

        if (defender.hp <= 0) {
          this.handleKnockout(slot, defenderSlot);
        }
      }
      this.updateHudBars();
    }, 300);
  }

  spawnSlashArc(attacker, type) {
    const color = attacker.colors ? attacker.colors.glow : 0xff3333;
    const arcGeo = new THREE.TorusGeometry(1.2, 0.08, 8, 32, Math.PI * 0.7);
    const arcMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    const arc = new THREE.Mesh(arcGeo, arcMat);
    arc.position.set(attacker.position.x + attacker.facing * 0.8, 1.4, 0.2);

    if (type === 'horizontal') arc.rotation.x = Math.PI / 2;
    else if (type === 'vertical') arc.rotation.y = attacker.facing > 0 ? 0 : Math.PI;
    else arc.rotation.z = Math.PI / 4;

    this.scene.add(arc);

    let op = 0.9;
    const fadeInterval = setInterval(() => {
      op -= 0.12;
      arcMat.opacity = op;
      arc.scale.multiplyScalar(1.05);
      if (op <= 0) {
        clearInterval(fadeInterval);
        this.scene.remove(arc);
        arcGeo.dispose();
        arcMat.dispose();
      }
    }, 25);
  }

  spawnSparks(x, y, z, colorHex = 0xffcc33, count = 30) {
    for (let i = 0; i < count; i++) {
      const geo = new THREE.SphereGeometry(0.045, 6, 6);
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const spark = new THREE.Mesh(geo, mat);
      spark.position.set(x, y, z);

      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 0.15 + 0.05;
      const vy = Math.random() * 0.12 + 0.03;

      this.scene.add(spark);
      this.particles.push({
        mesh: spark,
        vx: Math.cos(angle) * speed,
        vy: vy,
        vz: Math.sin(angle) * speed,
        life: 1.0,
        decay: Math.random() * 0.04 + 0.03
      });
    }
  }

  applyCameraShake(amount) {
    this.cameraShake = Math.max(this.cameraShake, amount);
  }

  showCombatFloatingText(x, text, color) {
    const el = document.createElement('div');
    el.className = 'combat-floater';
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${(x + 5.5) / 11 * 100}%`;
    document.getElementById('floating-combat-container').appendChild(el);
    setTimeout(() => { el.remove(); }, 1200);
  }

  sendHaptic(targetSlot, eventType, hp, ki, message) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'COMBAT_FEEDBACK',
        targetSlot,
        eventType,
        hp,
        ki,
        message
      }));
    }
  }

  handleKnockout(winnerSlot, loserSlot) {
    this.state = 'ROUND_OVER';
    const winner = this.players[winnerSlot];
    winner.wins++;
    this.lastRoundDecided = true;

    const orbEl = document.getElementById(`p${winnerSlot}-orb-${Math.min(this.winsNeeded, winner.wins)}`);
    if (orbEl) orbEl.classList.add('filled');

    const rematchBtn = document.getElementById('rematch-btn');
    const exitBtn = document.getElementById('match-exit-btn');
    if (winner.wins >= this.winsNeeded) {
      // Match decided
      this.matchOver = true;
      this.showBanner(`${winner.name.toUpperCase()} WINS THE MATCH!`, '天下無双');
      this.sendHaptic(winnerSlot, 'ko', winner.hp, winner.ki, '👑 MATCH WON! 👑');
      this.sendHaptic(loserSlot, 'damage', 0, 0, '💀 MATCH LOST 💀');
      rematchBtn.textContent = 'PLAY AGAIN';
      exitBtn.classList.remove('hidden');
    } else {
      this.showBanner(`${winner.name.toUpperCase()} WINS ROUND ${this.roundNumber}!`, '一本勝負');
      this.sendHaptic(winnerSlot, 'ko', winner.hp, winner.ki, '👑 ROUND WON! 👑');
      this.sendHaptic(loserSlot, 'damage', 0, 0, '💀 ROUND LOST 💀');
      rematchBtn.textContent = 'NEXT ROUND';
    }
    if (window.samuraiAudio) window.samuraiAudio.playGong();
    rematchBtn.classList.remove('hidden');
  }

  /* ------------------- MATCH FORMAT (BEST OF N) ------------------- */
  setBestOf(n) {
    if (!BEST_OF_CHOICES.includes(n) || this.state !== 'LOBBY') return;
    this.bestOf = n;
    this.winsNeeded = Math.ceil(n / 2);
    try { localStorage.setItem('katana_best_of', String(n)); } catch (e) {}
    this.renderOrbs();
    this.updateRoundIndicator();
    this.updateRoundsSelector();
  }

  updateRoundsSelector() {
    document.querySelectorAll('.rounds-opt').forEach(b => {
      b.classList.toggle('active', parseInt(b.dataset.n, 10) === this.bestOf);
    });
    const hint = document.getElementById('rounds-hint');
    if (hint) {
      hint.textContent = this.bestOf === 1
        ? 'One round decides the match'
        : `First to ${this.winsNeeded} round wins takes the match`;
    }
  }

  // One orb per round win needed, for each player
  renderOrbs() {
    [1, 2].forEach(s => {
      const box = document.getElementById(`p${s}-orbs`);
      if (!box) return;
      box.innerHTML = '';
      for (let i = 1; i <= this.winsNeeded; i++) {
        const orb = document.createElement('span');
        orb.id = `p${s}-orb-${i}`;
        orb.className = 'orb' + (this.players[s].wins >= i ? ' filled' : '');
        box.appendChild(orb);
      }
    });
  }

  updateRoundIndicator() {
    const el = document.getElementById('round-indicator');
    if (!el) return;
    el.textContent = this.bestOf === 1
      ? 'SINGLE ROUND'
      : `ROUND ${this.roundNumber} · BEST OF ${this.bestOf}`;
  }

  startNewMatch() {
    this.players[1].wins = 0;
    this.players[2].wins = 0;
    this.roundNumber = 1;
    this.matchOver = false;
    this.lastRoundDecided = false;
    document.getElementById('match-exit-btn').classList.add('hidden');
    this.renderOrbs();
    this.updateRoundIndicator();
  }

  // "NEXT ROUND" / "PLAY AGAIN" button
  nextRoundOrMatch() {
    if (this.matchOver) this.startNewMatch();
    else if (this.lastRoundDecided) this.roundNumber++;   // a draw replays the same round
    this.lastRoundDecided = false;
    document.getElementById('match-exit-btn').classList.add('hidden');
    this.resetRound();
  }

  startCountdown() {
    clearInterval(this.countdownInterval);
    clearInterval(this.timerInterval);
    this.state = 'COUNTDOWN';
    this.hideLobbyOverlay();
    document.getElementById('pause-btn').classList.remove('hidden');
    this.sendGameState('playing');

    let count = 3;
    const decider = this.winsNeeded > 1 &&
      this.players[1].wins === this.winsNeeded - 1 && this.players[2].wins === this.winsNeeded - 1;
    this.updateRoundIndicator();
    this.showBanner(decider ? 'FINAL ROUND' : `ROUND ${this.roundNumber}`, '勝負');
    if (window.samuraiAudio) window.samuraiAudio.playTaiko(true);

    const iv = this.countdownInterval = setInterval(() => {
      if (this.state === 'PAUSED') return; // frozen while paused
      count--;
      if (count === 2) {
        this.showBanner('FIGHT!', '始め');
        if (window.samuraiAudio) window.samuraiAudio.playGong();
      } else if (count <= 0) {
        clearInterval(iv);
        this.countdownInterval = null;
        document.getElementById('battle-announcement').classList.add('hidden');
        this.state = 'FIGHTING';
        this.startTimer();
      }
    }, 800);
  }

  startTimer() {
    clearInterval(this.timerInterval);
    this.roundTime = ROUND_SECONDS;
    document.getElementById('timer').textContent = this.roundTime;
    this.timerInterval = setInterval(() => {
      if (this.state !== 'FIGHTING') return;
      this.roundTime--;
      document.getElementById('timer').textContent = this.roundTime;
      if (this.roundTime <= 0) {
        clearInterval(this.timerInterval);
        if (this.players[1].hp > this.players[2].hp) this.handleKnockout(1, 2);
        else if (this.players[2].hp > this.players[1].hp) this.handleKnockout(2, 1);
        else {
          this.showBanner('DRAW - ROUND REPLAYS', '引分');
          this.state = 'ROUND_OVER';
          this.lastRoundDecided = false;
          const rb = document.getElementById('rematch-btn');
          rb.textContent = 'REPLAY ROUND';
          rb.classList.remove('hidden');
        }
      }
    }, 1000);
  }

  resetFighters() {
    this.botAI = { attackCooldown: 1.5, guardCooldown: 0, sawAttack: false };
    [1, 2].forEach(s => {
      const p = this.players[s];
      p.hp = 100;
      p.ghostHp = 100;
      p.ki = 0;
      p.position.set(s === 1 ? -3.2 : 3.2, 0, 0);
      p.targetX = s === 1 ? -3.2 : 3.2;
      p.isGuarding = false;
      p.isDashing = false;
      p.isStaggered = false;
      p.staggerTimer = 0;
      p.isJumping = false;
      p.jumpVy = 0;
      p.isCrouching = false;
      p.isKicking = false;
      p.kickTimer = 0;
      p.isAttacking = false;
      p.attackProgress = 0;
      p.joystickInput = { x: 0, y: 0 };
      if (p.meshGroup) {
        p.meshGroup.rotation.set(0, p.meshGroup.rotation.y, 0);
        p.meshGroup.scale.y = 1;
      }
    });
  }

  resetRound() {
    this.resetFighters();
    document.getElementById('rematch-btn').classList.add('hidden');
    document.getElementById('battle-announcement').classList.add('hidden');
    this.updateHudBars();
    this.startCountdown();
  }

  /* ------------------- LOBBY / START / PAUSE / EXIT ------------------- */
  hideLobbyOverlay() {
    const overlay = document.getElementById('pairing-overlay');
    if (overlay) overlay.classList.add('minimized');
    if (window.refreshLobbyToggleLabel) window.refreshLobbyToggleLabel();
  }

  showLobbyOverlay() {
    const overlay = document.getElementById('pairing-overlay');
    if (overlay) overlay.classList.remove('minimized');
    if (window.refreshLobbyToggleLabel) window.refreshLobbyToggleLabel();
  }

  // Start button is only usable once both real phones are connected
  updateLobbyControls() {
    const both = this.phoneConnected[1] && this.phoneConnected[2];
    const startBtn = document.getElementById('start-battle-btn');
    const hint = document.getElementById('lobby-hint');
    if (startBtn) startBtn.disabled = !both;
    if (hint) {
      hint.classList.toggle('ready', both);
      if (both) {
        hint.textContent = 'Both warriors connected — press START BATTLE when ready.';
      } else if (this.phoneConnected[1] || this.phoneConnected[2]) {
        hint.textContent = 'Waiting for the other player to connect… or play solo vs the AI bot.';
      } else {
        hint.textContent = 'Waiting for both players to connect… or play solo vs the AI bot.';
      }
    }
  }

  startBattle() {
    if (this.state !== 'LOBBY') return;
    if (!(this.phoneConnected[1] && this.phoneConnected[2])) return;
    this.practiceBotEnabled = false;
    this.sendGameMode('versus');
    this.restoreP2Name();
    this.startNewMatch();
    this.startCountdown();
  }

  // Tell the phones what the PC is doing: 'lobby' | 'playing' | 'paused'
  sendGameState(state) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'GAME_STATE', state }));
    }
  }

  // 'versus' | 'bot' : tells the server/phones, and hides Player 2 in the lobby while practising
  sendGameMode(mode) {
    document.body.classList.toggle('bot-mode', mode === 'bot');
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'GAME_MODE', mode }));
    }
  }

  currentPhoneState() {
    if (this.state === 'LOBBY') return 'lobby';
    if (this.state === 'PAUSED') return 'paused';
    return 'playing';
  }

  pauseGame() {
    if (!['COUNTDOWN', 'FIGHTING', 'ROUND_OVER'].includes(this.state)) return;
    this.prePauseState = this.state;
    this.state = 'PAUSED';
    document.getElementById('exit-confirm').classList.add('hidden');
    document.getElementById('pause-menu').classList.remove('hidden');
    this.sendGameState('paused');
  }

  resumeGame() {
    if (this.state !== 'PAUSED') return;
    this.state = this.prePauseState || 'FIGHTING';
    this.prePauseState = null;
    document.getElementById('pause-menu').classList.add('hidden');
    document.getElementById('exit-confirm').classList.add('hidden');
    this.sendGameState('playing');
  }

  togglePause() {
    if (this.state === 'PAUSED') this.resumeGame();
    else this.pauseGame();
  }

  restartRoundFromPause() {
    if (this.state !== 'PAUSED') return;
    document.getElementById('pause-menu').classList.add('hidden');
    const wasRoundOver = this.prePauseState === 'ROUND_OVER';
    this.prePauseState = null;
    if (wasRoundOver) this.nextRoundOrMatch();   // round already decided -> move on properly
    else this.resetRound();                      // mid-round restart: same round, no points change
  }

  // Leave the battle entirely and go back to the lobby (QR pairing screen)
  exitBattle() {
    clearInterval(this.countdownInterval);
    clearInterval(this.timerInterval);
    this.countdownInterval = null;
    this.timerInterval = null;
    this.prePauseState = null;
    this.state = 'LOBBY';

    // Back to a clean slate: no bot, no wins, full health
    this.practiceBotEnabled = false;
    this.sendGameMode('versus');
    this.restoreP2Name();
    this.resetFighters();
    [1, 2].forEach(s => {
      this.players[s].wins = 0;
      this.players[s].connected = this.phoneConnected[s];
      this.updateBadge(s, this.phoneConnected[s]);
      [1, 2].forEach(n => {
        const orb = document.getElementById(`p${s}-orb-${n}`);
        if (orb) orb.classList.remove('filled');
      });
    });
    this.startNewMatch();
    document.getElementById('match-exit-btn').classList.add('hidden');
    this.roundTime = ROUND_SECONDS;
    document.getElementById('timer').textContent = this.roundTime;
    this.updateHudBars();

    // Hide all in-battle UI
    document.getElementById('pause-menu').classList.add('hidden');
    document.getElementById('exit-confirm').classList.add('hidden');
    document.getElementById('pause-btn').classList.add('hidden');
    document.getElementById('rematch-btn').classList.add('hidden');
    document.getElementById('battle-announcement').classList.add('hidden');

    // Show the QR / pairing lobby again
    this.showLobbyOverlay();
    this.updateLobbyControls();
    this.sendGameState('lobby');
  }

  // Update Tekken Layered Health Bars
  updateHudBars() {
    [1, 2].forEach(slot => {
      const p = this.players[slot];
      const hpEl = document.getElementById(`p${slot}-hp-bar`);
      const ghostEl = document.getElementById(`p${slot}-hp-ghost`);
      const kiEl = document.getElementById(`p${slot}-ki-bar`);

      const currentHpPct = Math.max(0, p.hp);
      if (hpEl) hpEl.style.width = `${currentHpPct}%`;

      // Ghost HP smoothly drains behind main HP
      setTimeout(() => {
        p.ghostHp = Math.max(p.hp, currentHpPct);
        if (ghostEl) ghostEl.style.width = `${p.ghostHp}%`;
      }, 350);

      if (kiEl) kiEl.style.width = `${Math.max(0, p.ki)}%`;
    });
  }

  showBanner(mainText, kanjiText = '勝負') {
    const el = document.getElementById('battle-announcement');
    document.getElementById('banner-main-text').textContent = mainText;
    document.getElementById('banner-kanji').textContent = kanjiText;
    el.classList.remove('hidden');
  }

  /* ------------------- WEBSOCKET & QR ENGINE ------------------- */
  connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host || 'localhost:3000';
    this.ws = new WebSocket(`${protocol}//${host}`);

    this.ws.onopen = () => {
      console.log('[PC Game] WebSocket connected as HOST');
      this.ws.send(JSON.stringify({ type: 'HOST_REGISTER' }));
    };

    this.ws.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch (e) { return; }

      const { type } = data;
      if (type === 'KATANA_SWING' || type === 'PLAYER_ACTION') this.noteInput(data);
      if (type === 'HOST_REGISTERED') {
        if (data.arena) this.switchArena(data.arena);
        [1, 2].forEach(s => {
          this.phoneConnected[s] = !!data.players[s].connected;
          if (!(s === 2 && this.practiceBotEnabled)) {
            this.players[s].connected = this.phoneConnected[s];
            this.updateBadge(s, this.phoneConnected[s]);
          }
        });
        this.updateLobbyControls();
        this.sendGameState(this.currentPhoneState());
        this.sendGameMode(this.practiceBotEnabled ? 'bot' : 'versus');
      } else if (type === 'PLAYER_CONNECTED') {
        const slot = data.slot;
        this.phoneConnected[slot] = true;
        if (slot === 2 && this.practiceBotEnabled) { this.updateLobbyControls(); return; } // bot is Player 2
        this.players[slot].connected = true;
        this.updateWarriorVisuals(slot, data.profile);
        this.updateBadge(slot, true);
        this.updateLobbyControls();
        // The battle never auto-starts: someone has to press START BATTLE.
      } else if (type === 'GAME_CONTROL') {
        if (data.command === 'pause') this.pauseGame();
        else if (data.command === 'resume') this.resumeGame();
      } else if (type === 'PLAYER_PROFILE_UPDATED') {
        this.updateWarriorVisuals(data.slot, data.profile);
      } else if (type === 'ARENA_CHANGED') {
        this.switchArena(data.arena);
      } else if (this.practiceBotEnabled && data.slot === 2 && ['KATANA_MOTION', 'KATANA_SWING', 'PLAYER_ACTION', 'PLAYER_PROFILE_UPDATED'].includes(type)) {
        // practice mode: Player 2 is the AI bot, ignore any phone input for it
      } else if (type === 'KATANA_MOTION') {
        this.handleKatanaMotion(data.slot, data.motion);
      } else if (type === 'KATANA_SWING') {
        this.handleKatanaSwing(data.slot, data.swing);
      } else if (type === 'PLAYER_ACTION') {
        this.handlePlayerAction(data.slot, data.action, data.value);
      } else if (type === 'PLAYER_DISCONNECTED') {
        this.phoneConnected[data.slot] = false;
        if (!(data.slot === 2 && this.practiceBotEnabled)) {
          this.players[data.slot].connected = false;
          this.updateBadge(data.slot, false);
        }
        this.updateLobbyControls();
      }
    };

    this.ws.onclose = () => {
      setTimeout(() => { this.connectWebSocket(); }, 2000);
    };
  }

  updateBadge(slot, connected) {
    const badge = document.getElementById(`p${slot}-badge`);
    const statusText = document.getElementById(`p${slot}-status`);
    if (badge) {
      if (connected) {
        badge.classList.remove('waiting');
        badge.classList.add('ready');
        statusText.textContent = 'WARRIOR READY';
      } else {
        badge.classList.remove('ready');
        badge.classList.add('waiting');
        statusText.textContent = 'SCAN QR TO JOIN';
      }
    }
  }

  // Guaranteed Instant QR Code Loading
  async fetchServerInfo() {
    let hostIp = window.location.hostname || '127.0.0.1';
    let baseControllerUrl = `${window.location.protocol}//${window.location.host || 'localhost:3000'}`;

    try {
      const res = await fetch('/api/server-info');
      const info = await res.json();
      hostIp = info.primaryIp;
      baseControllerUrl = info.httpsUrl || info.httpUrl;
      document.getElementById('room-code-tag').textContent = info.roomCode;
      document.getElementById('wifi-ip-tag').textContent = hostIp;
    } catch (e) {
      console.warn('Using fallback location host for QR:', e);
      document.getElementById('wifi-ip-tag').textContent = hostIp;
    }

    const p1Url = `${baseControllerUrl}/controller.html?slot=1`;
    const p2Url = `${baseControllerUrl}/controller.html?slot=2`;

    document.getElementById('p1-direct-url').textContent = p1Url;
    document.getElementById('p2-direct-url').textContent = p2Url;

    // Load QR directly through HTTP image endpoint (instant and robust)
    const p1QrImg = document.getElementById('p1-qr');
    const p2QrImg = document.getElementById('p2-qr');

    if (p1QrImg) p1QrImg.src = `/api/qr?text=${encodeURIComponent(p1Url)}`;
    if (p2QrImg) p2QrImg.src = `/api/qr?text=${encodeURIComponent(p2Url)}`;
  }

  setupEventListeners() {
    document.getElementById('start-practice-btn').addEventListener('click', () => {
      this.enablePracticeBot();
    });

    document.getElementById('rematch-btn').addEventListener('click', () => {
      this.nextRoundOrMatch();
    });
    document.getElementById('match-exit-btn').addEventListener('click', () => this.exitBattle());

    // Match format selector (lobby)
    document.querySelectorAll('.rounds-opt').forEach(b => {
      b.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.setBestOf(parseInt(b.dataset.n, 10));
      });
    });
    this.renderOrbs();
    this.updateRoundIndicator();
    this.updateRoundsSelector();

    // Start / pause / resume / restart / exit
    const on = (id, fn) => {
      document.getElementById(id).addEventListener('click', (e) => {
        e.currentTarget.blur(); // so Space / Enter (swing keys) never re-trigger a button
        fn();
      });
    };
    on('start-battle-btn', () => this.startBattle());
    on('pause-btn', () => this.pauseGame());
    on('resume-btn', () => this.resumeGame());
    on('restart-btn', () => this.restartRoundFromPause());
    on('exit-btn', () => document.getElementById('exit-confirm').classList.remove('hidden'));
    on('exit-no-btn', () => document.getElementById('exit-confirm').classList.add('hidden'));
    on('exit-yes-btn', () => this.exitBattle());

    // Arena Selector Bar Clicks
    document.querySelectorAll('.arena-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        this.switchArena(btn.dataset.arena);
      });
    });

    // Keyboard controls for testing on PC directly (P1: WASD+Space+F, P2: Arrows+Enter+L)
    window.addEventListener('keydown', (e) => {
      // Esc or P = pause / resume
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        this.togglePause();
        return;
      }
      if (e.key === 'a' || e.key === 'A') this.handlePlayerAction(1, 'move_backward');
      if (e.key === 'd' || e.key === 'D') this.handlePlayerAction(1, 'move_forward');
      if (e.key === 'w' || e.key === 'W') this.handlePlayerAction(1, 'jump');
      if (e.key === 's' || e.key === 'S') this.handlePlayerAction(1, 'crouch', true);
      if (e.key === ' ') this.handleKatanaSwing(1, { intensity: 35, swingType: 'vertical' });
      if (e.key === 'f' || e.key === 'F') this.handlePlayerAction(1, 'kick');

      if (e.key === 'ArrowLeft') this.handlePlayerAction(2, 'move_forward');
      if (e.key === 'ArrowRight') this.handlePlayerAction(2, 'move_backward');
      if (e.key === 'ArrowUp') this.handlePlayerAction(2, 'jump');
      if (e.key === 'ArrowDown') this.handlePlayerAction(2, 'crouch', true);
      if (e.key === 'Enter') this.handleKatanaSwing(2, { intensity: 35, swingType: 'vertical' });
      if (e.key === 'l' || e.key === 'L') this.handlePlayerAction(2, 'kick');

      // Arena hotkeys (1: Sakura, 2: Volcano, 3: Cyber, 4: Bamboo)
      if (e.key === '1') this.switchArena('sakura');
      if (e.key === '2') this.switchArena('volcano');
      if (e.key === '3') this.switchArena('cyber');
      if (e.key === '4') this.switchArena('bamboo');
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 's' || e.key === 'S') this.handlePlayerAction(1, 'crouch', false);
      if (e.key === 'ArrowDown') this.handlePlayerAction(2, 'crouch', false);
    });
  }

  restoreP2Name() {
    const el = document.getElementById('p2-name');
    if (el && this.p2NameBackup) { el.textContent = this.p2NameBackup; this.p2NameBackup = null; }
  }

  enablePracticeBot() {
    this.practiceBotEnabled = true;
    this.sendGameMode('bot');            // phones switch to practice mode; only Player 1 plays
    const nameEl = document.getElementById('p2-name');
    if (nameEl && !this.p2NameBackup) this.p2NameBackup = nameEl.textContent;
    if (nameEl) nameEl.textContent = 'AI Training Bot';
    this.players[2].connected = true;
    this.updateBadge(2, true);
    document.getElementById('p2-status').textContent = 'AI TRAINING BOT';
    if (this.state === 'LOBBY') {
      this.hideLobbyOverlay(); // QR / pairing screen auto-hides
      this.startNewMatch();
      this.startCountdown();
    }
  }

  updateBot(delta) {
    if (!this.practiceBotEnabled || this.state !== 'FIGHTING') return;
    const bot = this.players[2];
    const player = this.players[1];
    const lv = BOT_LEVELS[this.botLevel] || BOT_LEVELS.normal;
    const ai = this.botAI;
    const rand = (a, b) => a + Math.random() * (b - a);
    const dt = Math.min(delta, 0.05);

    const dx = player.position.x - bot.position.x;
    const dist = Math.abs(dx);
    const dir = Math.sign(dx) || -1;

    ai.attackCooldown -= dt;
    ai.guardCooldown -= dt;

    // Footwork: close the gap, back off if crowded (frame-rate independent)
    if (!bot.isStaggered) {
      if (dist > 2.1) bot.targetX += dir * lv.speed * dt;
      else if (dist < 1.3) bot.targetX -= dir * lv.speed * 0.7 * dt;
      bot.targetX = THREE.MathUtils.clamp(bot.targetX, -5.5, 5.5);
    }

    // Reaction: look at the moment your swing STARTS, once, and only sometimes block it.
    if (player.isAttacking && !ai.sawAttack) {
      ai.sawAttack = true;
      if (dist < 2.6 && ai.guardCooldown <= 0 && !bot.isStaggered && Math.random() < lv.blockChance) {
        ai.guardCooldown = 1.0; // can't block again straight away -> punishable
        setTimeout(() => {
          if (!this.practiceBotEnabled || this.state !== 'FIGHTING') return;
          this.handlePlayerAction(2, 'guard', true);
          // Normally a plain block (takes chip damage); only rarely a perfect parry
          if (Math.random() >= lv.parryChance) bot.lastParryTime = 0;
          setTimeout(() => { this.handlePlayerAction(2, 'guard', false); }, 350);
        }, rand(lv.reactMin, lv.reactMax) * 1000);
      }
    } else if (!player.isAttacking) {
      ai.sawAttack = false;
    }

    // Its own attacks: on a cooldown, never while guarding / staggered / mid-swing
    if (dist < 2.3 && ai.attackCooldown <= 0 && !bot.isAttacking && !bot.isGuarding && !bot.isStaggered) {
      const types = ['vertical', 'horizontal', 'diagonal'];
      const st = types[Math.floor(Math.random() * types.length)];
      this.handleKatanaSwing(2, { intensity: rand(lv.intMin, lv.intMax), swingType: st });
      ai.attackCooldown = rand(lv.attackMin, lv.attackMax);
    }
  }

  /* ------------------- MAIN ANIMATION LOOP ------------------- */
  animate() {
    requestAnimationFrame(() => this.animate());

    // Paused: freeze animation/physics, keep drawing the last frame
    if (this.state === 'PAUSED') {
      this.clock.getDelta(); // discard so there is no time jump on resume
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const delta = this.clock.getDelta() * this.timeDilation;
    const time = performance.now() * 0.001;

    // Update Arena Particles
    if (this.arenaParticles && this.arenaParticleVelocities.length > 0) {
      const pos = this.arenaParticles.geometry.attributes.position.array;
      for (let i = 0; i < this.arenaParticleVelocities.length; i++) {
        const vel = this.arenaParticleVelocities[i];
        pos[i * 3 + 1] += vel.y;
        pos[i * 3] += vel.x;
        pos[i * 3 + 2] += vel.z;

        // Reset particle boundary
        if (this.currentArena === 'volcano') {
          if (pos[i * 3 + 1] > 8.0) pos[i * 3 + 1] = 0;
        } else if (this.currentArena === 'cyber') {
          if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 10;
        } else {
          if (pos[i * 3 + 1] < 0) {
            pos[i * 3 + 1] = 8.5;
            pos[i * 3] = (Math.random() - 0.5) * 16;
            pos[i * 3 + 2] = (Math.random() - 0.5) * 10;
          }
        }
      }
      this.arenaParticles.geometry.attributes.position.needsUpdate = true;
    }

    // Cyberpunk Arena: Lightning flashes
    if (this.currentArena === 'cyber') {
      this.lightningTimer += delta;
      if (this.lightningTimer > 4.5 && Math.random() < 0.03) {
        this.keyLight.intensity = 7.0;
        this.ambientLight.intensity = 3.5;
        this.lightningTimer = 0;
        setTimeout(() => {
          this.keyLight.intensity = 2.5;
          this.ambientLight.intensity = 1.2;
        }, 80);
      }
    }

    // Update Starburst Hit Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.mesh.position.x += p.vx;
      p.mesh.position.y += p.vy;
      p.mesh.position.z += p.vz;
      p.vy -= 0.006;
      p.life -= p.decay;
      p.mesh.scale.multiplyScalar(0.96);

      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }

    // Update Tekken Warriors
    [1, 2].forEach(slot => {
      const p = this.players[slot];
      if (!p.meshGroup) return;

      // Analog Joystick smooth movement
      if (p.joystickInput && Math.abs(p.joystickInput.x) > 0.12 && !p.isStaggered) {
        p.targetX += p.joystickInput.x * p.facing * 0.065;
        p.targetX = THREE.MathUtils.clamp(p.targetX, -5.5, 5.5);
      }

      p.position.x = THREE.MathUtils.lerp(p.position.x, p.targetX, 0.14);

      // Jump vertical physics
      if (p.isJumping) {
        p.position.y += p.jumpVy;
        p.jumpVy -= 0.0085;
        if (p.position.y <= 0) {
          p.position.y = 0;
          p.isJumping = false;
          p.jumpVy = 0;
        }
      }

      // Procedural Breathing & Stance Idle
      const breath = Math.sin(time * 3 + slot) * 0.025;
      if (p.chestMesh) p.chestMesh.scale.set(1.0 + breath, 1.0 + breath * 0.5, 1.0 + breath);

      // Procedural Flowing Cloth / Haori Sash physics
      if (p.sashMesh) {
        const moveVel = (p.targetX - p.position.x) * p.facing;
        const windWave = Math.sin(time * 6 + slot) * 0.15 - moveVel * 1.5;
        p.sashMesh.rotation.x = 0.2 + windWave;
        p.sashMesh.rotation.z = Math.cos(time * 4) * 0.08;
      }

      // Dynamic Head tracking (Samurais glare at each other)
      const enemySlot = slot === 1 ? 2 : 1;
      const enemy = this.players[enemySlot];
      if (p.headMesh && enemy.meshGroup) {
        const dx = (enemy.position.x - p.position.x) * p.facing;
        p.headMesh.rotation.y = THREE.MathUtils.clamp(dx * 0.08, -0.4, 0.4);
      }

      // Walking bob
      let walkBob = 0;
      if (!p.isJumping && Math.abs(p.position.x - p.targetX) > 0.05) {
        walkBob = Math.abs(Math.sin(time * 12)) * 0.08;
      }

      // Crouch scaling
      if (p.isCrouching && !p.isJumping) {
        p.meshGroup.scale.y = THREE.MathUtils.lerp(p.meshGroup.scale.y, 0.65, 0.25);
        p.meshGroup.position.set(p.position.x, -0.12, 0);
      } else {
        p.meshGroup.scale.y = THREE.MathUtils.lerp(p.meshGroup.scale.y, 1.0, 0.25);
        p.meshGroup.position.set(p.position.x, p.position.y + walkBob, 0);
      }

      // Kick animation tilt
      if (p.isKicking) {
        p.kickTimer -= delta;
        p.meshGroup.rotation.x = Math.sin(p.kickTimer * 10) * 0.28;
        if (p.kickTimer <= 0) {
          p.isKicking = false;
          p.meshGroup.rotation.x = 0;
        }
      }

      // Stagger animation
      if (p.isStaggered) {
        p.staggerTimer -= delta;
        p.meshGroup.rotation.z = Math.sin(time * 30) * 0.15;
        if (p.staggerTimer <= 0) {
          p.isStaggered = false;
          p.meshGroup.rotation.z = 0;
        }
      }

      // Katana rotation smoothing
      if (p.katanaMesh) {
        if (p.isAttacking) {
          p.attackProgress += delta * 4.5;
          const swingPhase = Math.sin(p.attackProgress * Math.PI);
          if (p.attackType === 'vertical') {
            p.katanaMesh.rotation.x = -1.2 + swingPhase * 2.8;
          } else if (p.attackType === 'horizontal') {
            p.katanaMesh.rotation.y = -1.0 + swingPhase * 2.5;
          } else {
            p.katanaMesh.rotation.z = -0.8 + swingPhase * 2.2;
          }
        } else {
          p.katanaMesh.rotation.x = THREE.MathUtils.lerp(p.katanaMesh.rotation.x, p.targetKatanaRot.x, 0.25);
          p.katanaMesh.rotation.y = THREE.MathUtils.lerp(p.katanaMesh.rotation.y, p.targetKatanaRot.y, 0.25);
          p.katanaMesh.rotation.z = THREE.MathUtils.lerp(p.katanaMesh.rotation.z, p.targetKatanaRot.z, 0.25);
        }
      }
    });

    this.updateBot(delta);

    // Cinematic Camera Tracking
    const midX = (this.players[1].position.x + this.players[2].position.x) / 2;
    const warriorDist = Math.abs(this.players[1].position.x - this.players[2].position.x);

    let targetCamX = midX * 0.65;
    let targetCamZ = Math.max(7.2, 5.5 + warriorDist * 0.45);

    if (this.cameraShake > 0) {
      targetCamX += (Math.random() - 0.5) * this.cameraShake;
      targetCamZ += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake *= 0.88;
      if (this.cameraShake < 0.01) this.cameraShake = 0;
    }

    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, targetCamX, 0.06);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetCamZ, 0.06);
    this.camera.lookAt(midX * 0.3, 1.5, 0);

    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.samuraiGame = new SamuraiGame();
});
