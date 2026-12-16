/**
 * Samurai Showdown - Mobile Phone Katana Controller
 * Gyroscope, Accelerometer motion tracking, gesture recognition,
 * customizable drag-and-arrange layout, virtual joystick (Forward/Backward/Jump/Crouch),
 * tactile kick button & responsive haptics.
 */

class MobileKatanaController {
  constructor() {
    this.ws = null;
    this.slot = null;
    this.roomCode = 'KATANA-1';

    // Warrior Profile
    this.profile = {
      name: 'Ronin',
      clan: 'crimson',
      armor: 'oni',
      blade: 'blood',
      stance: 'chudan'
    };

    // Live Combat Stats
    this.hp = 100;
    this.ki = 0;

    // Sensor Calibration & State
    this.sensorsActive = false;
    this.calibrated = false;
    this.calibOffset = { alpha: 0, beta: 0, gamma: 0 };
    this.lastMotion = { alpha: 0, beta: 0, gamma: 0 };
    this.lastSwingTime = 0;
    this.swingCooldown = 320; // ms

    // Custom Layout Edit State
    this.isEditMode = false;
    this.activeDragWidget = null;
    this.dragOffset = { x: 0, y: 0 };

    // Joystick State
    this.joystickActive = false;
    this.joystickPointerId = null;
    this.joystickCenter = { x: 0, y: 0 };
    this.joystickRadius = 42; // Max radius in px
    this.lastJoyJump = false;

    // Haptic support
    this.hasHaptics = !!window.AndroidHaptics || 'vibrate' in navigator;

    // Fallback swipe tracking for touch-slashing
    this.touchStart = null;

    this.init();
  }

  init() {
    this.parseQueryParams();
    this.setupProfileUI();
    this.setupLayoutRearranging();
    // In the Android app: a home button returns to the connect screen
    const homeBtn = document.getElementById('home-btn');
    if (homeBtn && window.AndroidApp) {
      homeBtn.classList.remove('hidden');
      homeBtn.addEventListener('click', () => window.AndroidApp.home());
    }
    this.setupJoystick();
    this.setupTactileButtons();
    this.setupMotionAndCombatUI();
    this.connectWebSocket();
    this.loadSavedLayout();
  }

  parseQueryParams() {
    const params = new URLSearchParams(window.location.search);
    const slotParam = params.get('slot');
    if (slotParam === '1' || slotParam === '2') {
      this.slot = parseInt(slotParam);
    }
  }

  /* ------------------- PROFILE FORGE UI ------------------- */
  setupProfileUI() {
    // Clan Picker Buttons
    document.querySelectorAll('.clan-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.clan-opt').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.profile.clan = btn.dataset.clan;
      });
    });

    // Armor / Helmet Picker Buttons
    document.querySelectorAll('.armor-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.armor-opt').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.profile.armor = btn.dataset.armor;
      });
    });

    // Blade Picker Buttons
    document.querySelectorAll('.blade-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.blade-opt').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.profile.blade = btn.dataset.blade;
      });
    });

    // Stance Picker Buttons
    document.querySelectorAll('.stance-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.stance-opt').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.profile.stance = btn.dataset.stance;
      });
    });

    // Arena Choice Buttons
    this.selectedArena = 'sakura';
    document.querySelectorAll('.arena-choice-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.arena-choice-opt').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedArena = btn.dataset.arena;
      });
    });

    // Name Preset Tags
    document.querySelectorAll('.preset-name').forEach(tag => {
      tag.addEventListener('click', () => {
        document.getElementById('warrior-name-input').value = tag.textContent;
      });
    });

    // Confirm Warrior & Enter Dojo Button
    document.getElementById('confirm-warrior-btn').addEventListener('click', () => {
      const nameInput = document.getElementById('warrior-name-input').value.trim();
      if (nameInput) this.profile.name = nameInput;

      // Send profile to PC server
      this.sendProfileUpdate();

      if (this.selectedArena && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'SELECT_ARENA', arena: this.selectedArena }));
      }

      // Show Combat screen
      document.getElementById('screen-profile').classList.add('hidden');
      document.getElementById('screen-combat').classList.remove('hidden');
      // If the PC hasn't started the duel yet, say so (inputs are ignored until it does)
      setTimeout(() => this.showGameStateOverlay(this.gameState), 50);

      // Refresh layout bounds once visible
      setTimeout(() => this.loadSavedLayout(), 50);

      // Request device motion & orientation sensors
      this.requestSensorPermissions();
      this.triggerHaptic([40, 30, 80]);
    });
  }

  /* ------------------- DRAG, RESIZE & ARRANGE LAYOUT SYSTEM ------------------- */
  // Controls can be dragged ANYWHERE on the screen and resized with the corner handle.
  // Layout is saved as fractions of the screen, so it survives rotation / different phones.
  setupLayoutRearranging() {
    const toggleBtn = document.getElementById('toggle-layout-btn');
    const resetBtn = document.getElementById('reset-layout-btn');
    const container = document.getElementById('rearrange-container');
    const banner = document.getElementById('edit-mode-banner');
    this.widgetScale = { 'widget-joystick': 1, 'widget-kick': 1, 'widget-guard': 1, 'widget-special': 1 };

    toggleBtn.addEventListener('click', () => {
      this.isEditMode = !this.isEditMode;
      if (this.isEditMode) {
        toggleBtn.textContent = '🔒 LOCK LAYOUT';
        toggleBtn.classList.add('active-edit');
        container.classList.add('edit-mode');
        banner.classList.remove('hidden');
        this.triggerHaptic([40, 40]);
      } else {
        toggleBtn.textContent = '🛠️ ARRANGE CONTROLS';
        toggleBtn.classList.remove('active-edit');
        container.classList.remove('edit-mode');
        banner.classList.add('hidden');
        this.saveLayout();
        this.triggerHaptic([60]);
      }
    });

    resetBtn.addEventListener('click', () => {
      this.resetDefaultLayout();
      this.triggerHaptic([30, 20, 30]);
    });

    document.querySelectorAll('.draggable-widget').forEach(widget => {
      // Resize handle (only visible in arrange mode)
      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      handle.textContent = '⤡';
      widget.appendChild(handle);

      let resizing = false;
      handle.addEventListener('pointerdown', (e) => {
        if (!this.isEditMode) return;
        e.preventDefault(); e.stopPropagation();
        resizing = true;
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove', (e) => {
        if (!resizing) return;
        e.preventDefault();
        const r = widget.getBoundingClientRect();
        // widget top-left is fixed (transform-origin: top left); pointer sets bottom-right
        const sx = (e.clientX - r.left) / widget.offsetWidth;
        const sy = (e.clientY - r.top) / widget.offsetHeight;
        this.setWidgetScale(widget, (sx + sy) / 2);
      });
      const endResize = (e) => {
        if (!resizing) return;
        resizing = false;
        try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
        this.clampWidget(widget);
        this.saveLayout();
      };
      handle.addEventListener('pointerup', endResize);
      handle.addEventListener('pointercancel', endResize);

      // Drag
      widget.addEventListener('pointerdown', (e) => {
        if (!this.isEditMode || e.target === handle) return;
        e.preventDefault();
        this.activeDragWidget = widget;
        const rect = widget.getBoundingClientRect();
        this.dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        widget.setPointerCapture(e.pointerId);
      });
      widget.addEventListener('pointermove', (e) => {
        if (!this.isEditMode || this.activeDragWidget !== widget) return;
        e.preventDefault();
        const c = container.getBoundingClientRect();
        widget.style.left = `${e.clientX - c.left - this.dragOffset.x}px`;
        widget.style.top = `${e.clientY - c.top - this.dragOffset.y}px`;
        this.clampWidget(widget);
      });
      const endDrag = (e) => {
        if (!this.isEditMode || this.activeDragWidget !== widget) return;
        this.activeDragWidget = null;
        try { widget.releasePointerCapture(e.pointerId); } catch (err) {}
        this.saveLayout();
      };
      widget.addEventListener('pointerup', endDrag);
      widget.addEventListener('pointercancel', endDrag);
    });

    window.addEventListener('resize', () => this.loadSavedLayout());
  }

  setWidgetScale(widget, scale) {
    const s = Math.max(0.6, Math.min(2.4, scale));
    this.widgetScale[widget.id] = s;
    widget.style.setProperty('--s', s);
    this.clampWidget(widget);
  }

  // keep a widget fully on screen
  clampWidget(widget) {
    const container = document.getElementById('rearrange-container');
    const cw = container.clientWidth, ch = container.clientHeight;
    const s = this.widgetScale[widget.id] || 1;
    const w = widget.offsetWidth * s, h = widget.offsetHeight * s;
    const x = Math.max(0, Math.min(cw - w, parseFloat(widget.style.left) || 0));
    const y = Math.max(0, Math.min(ch - h, parseFloat(widget.style.top) || 0));
    widget.style.left = `${x}px`;
    widget.style.top = `${y}px`;
  }

  saveLayout() {
    const container = document.getElementById('rearrange-container');
    const cw = container.clientWidth, ch = container.clientHeight;
    if (!cw || !ch) return;
    const layout = {};
    ['widget-joystick', 'widget-kick', 'widget-guard', 'widget-special'].forEach(id => {
      const el = document.getElementById(id);
      if (el) layout[id] = {
        x: (parseFloat(el.style.left) || 0) / cw,
        y: (parseFloat(el.style.top) || 0) / ch,
        s: this.widgetScale[id] || 1
      };
    });
    try { localStorage.setItem('katana_controls_layout_v2', JSON.stringify(layout)); } catch (e) {}
  }

  loadSavedLayout() {
    const container = document.getElementById('rearrange-container');
    const cw = container.clientWidth, ch = container.clientHeight;
    if (!cw || !ch) return;
    let layout = null;
    try { layout = JSON.parse(localStorage.getItem('katana_controls_layout_v2')); } catch (e) {}
    if (!layout) return this.resetDefaultLayout(false);
    Object.keys(layout).forEach(id => {
      const el = document.getElementById(id);
      if (!el || !layout[id]) return;
      this.widgetScale[id] = layout[id].s || 1;
      el.style.setProperty('--s', this.widgetScale[id]);
      el.style.left = `${layout[id].x * cw}px`;
      el.style.top = `${layout[id].y * ch}px`;
      this.clampWidget(el);
    });
    // Layout saved before the Special button became movable: give it a default spot
    const sp = document.getElementById('widget-special');
    if (sp && !sp.style.left) {
      sp.style.left = `${Math.max(0, (cw - 240) / 2)}px`;
      sp.style.top = `${Math.max(0, ch - 70)}px`;
      this.clampWidget(sp);
    }
  }

  resetDefaultLayout(clearSaved = true) {
    const container = document.getElementById('rearrange-container');
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const place = (id, x, y) => {
      const el = document.getElementById(id);
      if (!el) return;
      this.widgetScale[id] = 1;
      el.style.setProperty('--s', 1);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      this.clampWidget(el);
    };
    // keep clear of the Special button strip at the bottom (~70px)
    place('widget-joystick', 14, h - 240);
    place('widget-kick', w - 112, h - 225);
    place('widget-guard', w - 205, h - 190);
    place('widget-special', Math.max(0, (w - 240) / 2), h - 70);
    if (clearSaved) { try { localStorage.removeItem('katana_controls_layout_v2'); } catch (e) {} }
  }

  /* ------------------- VIRTUAL JOYSTICK ENGINE ------------------- */
  setupJoystick() {
    const base = document.getElementById('joystick-base');
    const thumb = document.getElementById('joystick-thumb');

    base.addEventListener('pointerdown', (e) => {
      if (this.isEditMode) return;
      e.preventDefault();
      this.joystickActive = true;
      this.joystickPointerId = e.pointerId;
      base.setPointerCapture(e.pointerId);

      const rect = base.getBoundingClientRect();
      this.joystickCenter = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      };

      this.updateJoystickPosition(e.clientX, e.clientY, thumb);
    });

    base.addEventListener('pointermove', (e) => {
      if (!this.joystickActive || this.joystickPointerId !== e.pointerId) return;
      e.preventDefault();
      this.updateJoystickPosition(e.clientX, e.clientY, thumb);
    });

    const releaseJoystick = (e) => {
      if (!this.joystickActive || this.joystickPointerId !== e.pointerId) return;
      this.joystickActive = false;
      this.joystickPointerId = null;
      try { base.releasePointerCapture(e.pointerId); } catch (err) {}

      // Snap back to center
      thumb.style.transform = 'translate(0px, 0px)';
      this.lastJoyJump = false;

      // Dispatch zero movement
      this.sendAction('joystick', { x: 0, y: 0 });
    };

    base.addEventListener('pointerup', releaseJoystick);
    base.addEventListener('pointercancel', releaseJoystick);
  }

  updateJoystickPosition(clientX, clientY, thumb) {
    const dx = clientX - this.joystickCenter.x;
    const dy = clientY - this.joystickCenter.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const joyScale = (this.widgetScale && this.widgetScale['widget-joystick']) || 1;
    const maxR = this.joystickRadius * joyScale; // screen px

    let clampedX = dx;
    let clampedY = dy;
    if (dist > maxR) {
      clampedX = (dx / dist) * maxR;
      clampedY = (dy / dist) * maxR;
    }

    thumb.style.transform = `translate(${clampedX / joyScale}px, ${clampedY / joyScale}px)`;

    // Normalized axes [-1.0, 1.0]
    const normX = clampedX / maxR; // -1 = Back, +1 = Forward
    const normY = clampedY / maxR; // -1 = Jump (Up), +1 = Crouch (Down)

    // Trigger haptic jump pulse when pushing hard up
    if (normY < -0.65 && !this.lastJoyJump) {
      this.lastJoyJump = true;
      this.triggerHaptic([35]);
    } else if (normY >= -0.3) {
      this.lastJoyJump = false;
    }

    // Stream joystick values to PC
    this.sendAction('joystick', { x: normX, y: normY });
  }

  /* ------------------- TACTILE COMBAT BUTTONS ------------------- */
  setupTactileButtons() {
    const kickBtn = document.getElementById('btn-kick');
    const guardBtn = document.getElementById('btn-guard');
    const specialBtn = document.getElementById('btn-special');

    // Kick Button
    kickBtn.addEventListener('pointerdown', (e) => {
      if (this.isEditMode) return;
      e.preventDefault();
      this.sendAction('kick');
      this.triggerHaptic([70]);

      // Move indicator toast
      const tag = document.getElementById('current-move-badge');
      if (tag) {
        tag.textContent = 'MARTIAL KICK!';
        tag.classList.add('flash');
        setTimeout(() => tag.classList.remove('flash'), 300);
      }
    });

    // Guard / Parry Button
    guardBtn.addEventListener('pointerdown', (e) => {
      if (this.isEditMode) return;
      e.preventDefault();
      guardBtn.classList.add('active-guard');
      this.sendAction('guard', true);
      this.triggerHaptic([45]);
    });

    const releaseGuard = (e) => {
      if (this.isEditMode) return;
      e.preventDefault();
      guardBtn.classList.remove('active-guard');
      this.sendAction('guard', false);
    };
    guardBtn.addEventListener('pointerup', releaseGuard);
    guardBtn.addEventListener('pointercancel', releaseGuard);

    // Special Ki Burst
    specialBtn.addEventListener('pointerdown', (e) => {
      if (this.isEditMode) return;
      e.preventDefault();
      if (this.ki >= 100) {
        this.sendAction('special');
        this.triggerHaptic([120, 40, 160]);
      }
    });
  }

  /* ------------------- MOTION SENSORS & TILT ------------------- */
  sendGameControl(command) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'GAME_CONTROL', command }));
    }
  }

  setupMotionAndCombatUI() {
    const pauseBtn = document.getElementById('phone-pause-btn');
    if (pauseBtn) pauseBtn.addEventListener('click', () => this.sendGameControl('pause'));

    // Calibrate Katana Button
    document.getElementById('calibrate-btn').addEventListener('click', () => {
      this.calibrateSensors();
    });

    // Fallback swipe strip
    const slashPad = document.getElementById('touch-slash-pad');
    slashPad.addEventListener('pointerdown', (e) => {
      this.touchStart = { x: e.clientX, y: e.clientY, time: performance.now() };
    });

    slashPad.addEventListener('pointerup', (e) => {
      if (!this.touchStart) return;
      const dx = e.clientX - this.touchStart.x;
      const dy = e.clientY - this.touchStart.y;
      const dt = Math.max(1, performance.now() - this.touchStart.time);
      const dist = Math.sqrt(dx * dx + dy * dy);
      const speed = (dist / dt) * 10;

      if (dist > 35) {
        let type = 'vertical';
        if (Math.abs(dx) > Math.abs(dy) * 1.3) {
          type = 'horizontal';
        } else if (Math.abs(dx) > Math.abs(dy) * 0.7) {
          type = 'diagonal';
        }

        const intensity = Math.min(50, Math.max(15, speed * 2.5));
        this.triggerSwingEvent(intensity, type);
      }
      this.touchStart = null;
    });
  }

  // Request Gyroscope & Accelerometer permissions on iOS / Android
  async requestSensorPermissions() {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const orientPerm = await DeviceOrientationEvent.requestPermission();
        if (orientPerm === 'granted') {
          this.listenOrientation();
        }
      } catch (err) {}

      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        try {
          const motionPerm = await DeviceMotionEvent.requestPermission();
          if (motionPerm === 'granted') {
            this.listenMotion();
          }
        } catch (err) {}
      }
    } else {
      this.listenOrientation();
      this.listenMotion();
    }
  }

  listenOrientation() {
    window.addEventListener('deviceorientation', (e) => {
      this.sensorsActive = true;
      let alpha = e.alpha || 0;
      let beta = e.beta || 0;
      let gamma = e.gamma || 0;

      if (this.calibrated) {
        alpha = (alpha - this.calibOffset.alpha + 360) % 360;
        beta = beta - this.calibOffset.beta;
        gamma = gamma - this.calibOffset.gamma;
      }

      this.lastMotion = { alpha, beta, gamma };

      // Update phone visual blade angle indicator
      this.updatePhoneKatanaVisuals(alpha, beta, gamma);

      // Throttled transmission to PC over WebSocket (40Hz)
      const now = performance.now();
      if (!this._lastOrientSend || now - this._lastOrientSend > 25) {
        this._lastOrientSend = now;
        this.sendKatanaMotion(alpha, beta, gamma);
      }
    }, true);
  }

  listenMotion() {
    window.addEventListener('devicemotion', (e) => {
      this.sensorsActive = true;
      const acc = e.accelerationIncludingGravity || e.acceleration || { x: 0, y: 0, z: 0 };
      const rot = e.rotationRate || { alpha: 0, beta: 0, gamma: 0 };

      const ax = acc.x || 0;
      const ay = acc.y || 0;
      const az = acc.z || 0;

      const totalAccel = Math.sqrt(ax * ax + ay * ay + az * az);
      const accelDelta = Math.abs(totalAccel - 9.8);

      const rotMagnitude = Math.sqrt(
        (rot.alpha || 0) ** 2 +
        (rot.beta || 0) ** 2 +
        (rot.gamma || 0) ** 2
      );

      this.updateIntensityMeter(accelDelta, rotMagnitude);

      // SWING DETECTION: Sudden acceleration spike or high rotation rate
      const now = performance.now();
      if (accelDelta > 15 || rotMagnitude > 300) {
        if (now - this.lastSwingTime > this.swingCooldown) {
          this.lastSwingTime = now;

          let swingType = 'vertical';
          if (Math.abs(rot.gamma || 0) > Math.abs(rot.beta || 0) * 1.3) {
            swingType = 'horizontal';
          } else if (Math.abs(rot.alpha || 0) > 350) {
            swingType = 'diagonal';
          }

          const intensity = Math.min(60, accelDelta * 1.5 + rotMagnitude * 0.05);
          this.triggerSwingEvent(intensity, swingType);
        }
      }
    }, true);
  }

  calibrateSensors() {
    this.calibOffset = {
      alpha: this.lastMotion.alpha || 0,
      beta: this.lastMotion.beta || 0,
      gamma: this.lastMotion.gamma || 0
    };
    this.calibrated = true;
    this.triggerHaptic([30, 20, 30]);

    const calibBtn = document.getElementById('calibrate-btn');
    calibBtn.textContent = '✓ CALIBRATED';
    setTimeout(() => { calibBtn.textContent = 'RE-CALIBRATE'; }, 1500);
  }

  updatePhoneKatanaVisuals(alpha, beta, gamma) {
    const bladeVisual = document.getElementById('phone-blade-svg');
    if (bladeVisual) {
      bladeVisual.style.transform = `rotate(${-gamma * 1.2}deg) scale(${1 + beta * 0.003})`;
    }
  }

  updateIntensityMeter(accel, rot) {
    const meter = document.getElementById('intensity-bar');
    const intensityVal = Math.min(100, Math.round(accel * 4 + rot * 0.1));
    if (meter) {
      meter.style.width = `${intensityVal}%`;
      if (intensityVal > 60) {
        meter.style.backgroundColor = '#ef4444';
      } else if (intensityVal > 30) {
        meter.style.backgroundColor = '#f59e0b';
      } else {
        meter.style.backgroundColor = '#10b981';
      }
    }
  }

  triggerSwingEvent(intensity, swingType) {
    this.triggerHaptic([25]);

    const tag = document.getElementById('current-move-badge');
    if (tag) {
      tag.textContent = `${swingType.toUpperCase()} SLASH!`;
      tag.classList.add('flash');
      setTimeout(() => tag.classList.remove('flash'), 300);
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'KATANA_SWING',
        swing: {
          intensity,
          swingType,
          timestamp: performance.now()
        }
      }));
    }
  }

  /* ------------------- HAPTICS & WEBSOCKET ------------------- */
  // pattern: number or [on, off, on, ...] in ms. In the Android app this goes through the
  // native Vibrator (full strength, works with no tap needed); in a browser it uses navigator.vibrate.
  triggerHaptic(pattern) {
    const arr = Array.isArray(pattern) ? pattern : [pattern];
    try {
      if (window.AndroidHaptics && window.AndroidHaptics.vibrate) {
        window.AndroidHaptics.vibrate(JSON.stringify(arr));
      } else if (navigator.vibrate) {
        navigator.vibrate(arr);
      }
    } catch (e) {}
  }

  sendKatanaMotion(alpha, beta, gamma) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'KATANA_MOTION',
        motion: { alpha, beta, gamma }
      }));
    }
  }

  sendAction(action, value = null) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'ACTION',
        action,
        value
      }));
    }
  }

  sendProfileUpdate() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'PROFILE_UPDATE',
        profile: this.profile
      }));
    }
  }

  connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    this.ws = new WebSocket(`${protocol}//${host}`);

    this.ws.onopen = () => {
      this.ws.send(JSON.stringify({
        type: 'CONTROLLER_JOIN',
        slot: this.slot
      }));
      this.startPingLoop();
    };

    this.ws.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch (e) {
        return;
      }

      const { type } = data;

      if (type === 'JOINED_SUCCESS') {
        this.slot = data.slot;
        document.getElementById('assigned-slot-badge').textContent = `PLAYER ${this.slot}`;
        document.getElementById('combat-player-tag').textContent = `PLAYER ${this.slot}`;

        if (this.slot === 1) {
          document.getElementById('warrior-name-input').value = 'Crimson Ronin';
          this.profile.clan = 'crimson';
        } else {
          document.getElementById('warrior-name-input').value = 'Azure Bushi';
          this.profile.clan = 'azure';
        }
      } else if (type === 'GAME_STATE') {
        this.showGameStateOverlay(data.state);
      } else if (type === 'GAME_MODE') {
        this.applyMode(data.mode, data.lock);
      } else if (type === 'HAPTIC_EVENT') {
        this.handleHapticEvent(data);
      } else if (type === 'PONG') {
        const rtt = Math.round(performance.now() - data.timestamp);
        const pingEl = document.getElementById('ping-display');
        if (pingEl) pingEl.textContent = `${rtt}ms`;
      }
    };

    this.ws.onclose = () => {
      setTimeout(() => this.connectWebSocket(), 2000);
    };
  }

  // 'bot' = practice vs AI (only Player 1 plays) | 'versus' = normal 2-player
  // lock === true only when practice mode is on AND a Player 1 phone is already playing.
  // A lone phone (even if it joined as Player 2) is never locked: the server maps it to Player 1.
  applyMode(mode, lock) {
    this.mode = mode;
    const bot = mode === 'bot';
    document.querySelectorAll('.bot-only').forEach(el => el.classList.toggle('hidden', !bot));
    const locked = bot && (lock === undefined ? this.slot === 2 : !!lock);
    const lockEl = document.getElementById('bot-lock');
    if (lockEl) lockEl.classList.toggle('hidden', !locked);
    if (locked) this.triggerHaptic([60]);
  }

  // Mirrors the PC: 'paused' (full-screen overlay) | 'lobby' (small banner: duel not started) | 'playing'
  showGameStateOverlay(state) {
    this.gameState = state;
    const overlay = document.getElementById('game-state-overlay');
    let banner = document.getElementById('game-state-banner');
    const combatScreen = document.getElementById('screen-combat');
    const onCombatScreen = combatScreen && !combatScreen.classList.contains('hidden');

    // --- lobby: non-blocking banner, only on the combat screen
    if (state === 'lobby' && onCombatScreen) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'game-state-banner';
        banner.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:9998;' +
          'padding:8px 16px;border-radius:20px;background:rgba(127,29,29,0.92);border:1px solid #f87171;' +
          'color:#fee2e2;font-size:14px;font-weight:700;letter-spacing:1px;text-align:center;pointer-events:none;' +
          'max-width:92vw;';
        banner.textContent = '⏳ Waiting for the PC to start the duel (START BATTLE / Practice vs AI)';
        document.body.appendChild(banner);
      }
      banner.style.display = 'block';
    } else if (banner) {
      banner.style.display = 'none';
    }

    // --- paused: full-screen overlay with a Resume button
    if (state !== 'paused') {
      if (overlay) overlay.style.display = 'none';
      return;
    }
    let el = overlay;
    if (!el) {
      el = document.createElement('div');
      el.id = 'game-state-overlay';
      el.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;' +
        'align-items:center;justify-content:center;gap:10px;text-align:center;padding:24px;' +
        'background:rgba(3,4,8,0.88);color:#f8fafc;font-family:Rajdhani,sans-serif;touch-action:none;';
      el.innerHTML = '<div style="font-size:40px;font-weight:800;letter-spacing:6px;color:#fbbf24;">⏸ PAUSED</div>' +
        '<div style="font-size:17px;color:#cbd5e1;letter-spacing:1px;">The duel is frozen. Tap resume (or resume on the PC).</div>' +
        '<button id="gso-resume" style="margin-top:14px;padding:14px 38px;font-size:20px;font-weight:800;letter-spacing:3px;' +
        'border:none;border-radius:8px;background:linear-gradient(135deg,#d4af37,#b45309);color:#0f172a;">▶ RESUME</button>';
      el.querySelector('#gso-resume').addEventListener('click', () => this.sendGameControl('resume'));
      document.body.appendChild(el);
    }
    el.style.display = 'flex';
    this.sendAction('joystick', { x: 0, y: 0 });
    this.sendAction('guard', false);
  }

  handleHapticEvent(data) {
    const { eventType, hp, ki, message } = data;

    if (hp !== undefined) this.hp = hp;
    if (ki !== undefined) this.ki = ki;

    const hpBar = document.getElementById('phone-hp-bar');
    const kiBar = document.getElementById('phone-ki-fill');
    const specialBtn = document.getElementById('btn-special');

    if (hpBar) hpBar.style.width = `${Math.max(0, this.hp)}%`;
    if (kiBar) kiBar.style.width = `${Math.max(0, this.ki)}%`;

    if (specialBtn) {
      if (this.ki >= 100) {
        specialBtn.classList.add('ready-glow');
        this.triggerHaptic([30, 30, 30, 30, 60]);
      } else {
        specialBtn.classList.remove('ready-glow');
      }
    }

    if (message) {
      const banner = document.getElementById('combat-status-toast');
      if (banner) {
        banner.textContent = message;
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), 800);
      }
    }

    // Dynamic Haptic Patterns
    switch (eventType) {
      case 'hit':        // your sword connected
        this.triggerHaptic([90, 30, 140]);
        break;
      case 'swing':      // your slash was blocked
        this.triggerHaptic([40, 25, 40]);
        break;
      case 'clash':
        this.triggerHaptic([120, 30, 120, 30, 180]);
        break;
      case 'parry':
        this.triggerHaptic([150, 40, 150, 40, 220]);
        break;
      case 'damage':
        this.triggerHaptic([260]);
        break;
      case 'ko':
        this.triggerHaptic([400, 100, 400]);
        break;
    }
  }

  startPingLoop() {
    setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'PING', timestamp: performance.now() }));
      }
    }, 2000);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.katanaController = new MobileKatanaController();
});
