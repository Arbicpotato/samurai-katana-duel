# ⚔️ SAMURAI SHOWDOWN: 2-PLAYER MOTION KATANA DUEL ⚔️

A 2-player motion-controlled samurai katana fighting game where two players duel with physical smartphones as katanas over local Wi-Fi while the battle is displayed in 3D on a PC screen.

---

## 📦 How to Get the App for PC & Android APK

### 1. 📱 For the Phone (Android APK)
The Android APK has been compiled and is ready for use:

- **Option A: Direct File on PC**
  - The compiled APK is located right in your workspace:  
    👉 [`c:\Users\admin\Desktop\gemini\SamuraiKatana.apk`](file:///c:/Users/admin/Desktop/gemini/SamuraiKatana.apk) (Size: 2.9 MB)
  - You can copy this file to your phone via USB or WhatsApp/Drive and tap it to install!

- **Option B: Direct Wi-Fi Download via Phone Browser (No USB cable needed!)**
  - While the game server is running, open Chrome on your phone and go to:
    ```
    http://<YOUR_PC_IP>:3000/SamuraiKatana.apk
    ```
  - Tap **Download & Install**. When launched, the app prompts you for the PC IP and connects instantly!

- **Option C: 1-Tap PWA Installation (Instant WebAPK without downloading unknown files)**
  - Open `http://<YOUR_PC_IP>:3000/controller.html` on Chrome on your phone.
  - Chrome will show an **"Install App"** / **"Add to Home Screen"** prompt.
  - Tapping it automatically generates and installs the native Android WebAPK with its own home screen icon!

- **Rebuilding the APK**:
  - If you modify the native Android wrapper in `android/`, you can recompile anytime by running:
    ```bash
    npm run build:apk
    ```

---

### 2. 🖥️ For the PC (Standalone Desktop App)
You don't need to manually open a browser or manage command lines:

- **1-Click Desktop Launcher**:
  - Double-click **[`Launch-PC-Game.bat`](file:///c:/Users/admin/Desktop/gemini/Launch-PC-Game.bat)** in this folder.
  - *Or in PowerShell*: run `.\Launch-PC-Game.ps1` or `npm run app`.
- **What it does**:
  1. Silently boots the local WebSocket & HTTP/HTTPS game server in the background.
  2. Launches the game in **Native Windows Standalone App Mode** (`msedge --app=...` / `chrome --app=...`) in full-screen with hardware acceleration, high refresh rate, and zero browser toolbars or tabs!
  3. When you are done playing, closing the window automatically shuts down the background server.

---

## 🎮 How to Play

1. **Start the PC Game**:
   - Double-click `Launch-PC-Game.bat`.
2. **Connect Phone 1 & Phone 2**:
   - Make sure your phones are on the same Wi-Fi.
   - Scan the **Player 1** and **Player 2** QR codes on the PC screen (or open the `SamuraiKatana` APK).
3. **Customize & Arrange**:
   - Pick your warrior name, clan color (Crimson, Azure, Shadow, Jade), helmet, and katana blade.
   - Tap **"⚔️ ENTER DOJO ARENA"**.
   - Tap **"🛠️ ARRANGE CONTROLS"** on the phone to drag the **Joystick** and **Kick button** to your preferred hand position, then tap **"🔒 LOCK LAYOUT"**.
4. **Motion Katana Duels**:
   - Hold your phone upright like a sword handle and tap **"CALIBRATE KATANA"**.
   - **Move / Jump / Crouch**: Use the 2D joystick (Up = Jump, Down = Crouch, Left/Right = Footwork).
   - **Kick**: Tap the `🥋 KICK` button to break enemy blocks!
   - **Slash**: Physically swing your phone to unleash vertical cleaves, horizontal slices, and thrusts!
   - **Haptics**: Feel the recoil on your phone during blade clashes, perfect parries, and strikes!
